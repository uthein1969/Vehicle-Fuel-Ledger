import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';

export type UserRole = 'admin' | 'super_user' | 'user';

export function isValidUserRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'super_user' || value === 'user';
}

export function normalizeUserRole(value: unknown): UserRole {
  if (value === 'admin') return 'admin';
  if (value === 'super_user') return 'super_user';
  return 'user';
}

export function formatRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin (All Functions)';
  if (role === 'super_user') return 'User (Super Level)';
  return 'User (Dashboard & Report Only)';
}

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: number;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

const SESSION_TTL_HOURS = 12;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derivedBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

export function verifyPlaintextConstantTime(input: string, expected: string): boolean {
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: number): Promise<{ token: string; expiresAt: string }> {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_HOURS * 60 * 60 * 1000).toISOString();

  await db.execute({
    sql: `DELETE FROM sessions WHERE expires_at < ?`,
    args: [now.toISOString()],
  });

  await db.execute({
    sql: `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    args: [tokenHash, userId, now.toISOString(), expiresAt],
  });

  return { token: rawToken, expiresAt };
}

export async function deleteSessionByHash(tokenHash: string): Promise<void> {
  const db = getDb();
  await db.execute({
    sql: `DELETE FROM sessions WHERE token_hash = ?`,
    args: [tokenHash],
  });
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export async function logActivity(params: {
  userId?: number | null;
  username: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details: string;
  ipAddress?: string;
}): Promise<void> {
  try {
    const db = getDb();
    await db.execute({
      sql: `INSERT INTO activity_logs
            (user_id, username, user_role, action, entity_type, entity_id, details, ip_address, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        params.userId ?? null,
        params.username.slice(0, 64),
        params.userRole.slice(0, 24),
        params.action.slice(0, 64),
        params.entityType.slice(0, 48),
        params.entityId !== undefined && params.entityId !== null ? String(params.entityId).slice(0, 64) : null,
        params.details.slice(0, 1000),
        (params.ipAddress || 'unknown').slice(0, 64),
        new Date().toISOString(),
      ],
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token || token.length < 32) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const db = getDb();
    const result = await db.execute({
      sql: `SELECT u.id, u.username, u.full_name, u.role, u.is_active, s.expires_at
            FROM sessions s
            INNER JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?`,
      args: [tokenHash],
    });

    if (result.rows.length === 0) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    const row = result.rows[0];
    const expiresAt = String(row.expires_at);
    if (new Date(expiresAt).getTime() <= Date.now()) {
      await deleteSessionByHash(tokenHash);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    if (Number(row.is_active) !== 1) {
      await deleteSessionByHash(tokenHash);
      res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
      return;
    }

    req.user = {
      id: Number(row.id),
      username: String(row.username),
      full_name: String(row.full_name),
      role: normalizeUserRole(row.role),
      is_active: Number(row.is_active),
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

export function requireSuperOrAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin' && req.user.role !== 'super_user') {
    res.status(403).json({ error: 'Super Level User or Administrator permission required for this action.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator permission required for this action.' });
    return;
  }
  next();
}
