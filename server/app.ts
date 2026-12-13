import 'dotenv/config';
import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, getDbMode, initDatabase, isVercelWithoutTurso } from './db.ts';
import {
  createSession,
  deleteSessionByHash,
  formatRoleLabel,
  getClientIp,
  hashPassword,
  isValidUserRole,
  logActivity,
  normalizeUserRole,
  requireAdmin,
  requireAuth,
  requireSuperOrAdmin,
  verifyPassword,
  verifyPlaintextConstantTime,
  type AuthedRequest,
} from './auth.ts';
import {
  generateFuelReportWorkbook,
  type ExportFuelEntry,
  type ExportVehicleSummary,
  type ReportType,
} from './excel.ts';
import {
  normalizeVehicleCategory,
  validateFuelEntryPayload,
  validatePasswordStrength,
  validateSlipImage,
  validateUsername,
  validateVehicleProfilePayload,
  type DailyTripLog,
  type EntryMode,
} from './validation.ts';

interface FuelFilterParams {
  vehicleNo?: string;
  startDate?: string;
  endDate?: string;
  petrolShop?: string;
  search?: string;
}

function parseFilters(query: Request['query']): FuelFilterParams {
  const vehicleNo = typeof query.vehicleNo === 'string' ? query.vehicleNo.trim().toUpperCase() : '';
  const startDate =
    typeof query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.startDate.trim())
      ? query.startDate.trim()
      : '';
  const endDate =
    typeof query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.endDate.trim())
      ? query.endDate.trim()
      : '';
  const petrolShop = typeof query.petrolShop === 'string' ? query.petrolShop.trim() : '';
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  return {
    vehicleNo: vehicleNo || undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    petrolShop: petrolShop || undefined,
    search: search || undefined,
  };
}

function buildWhereClause(filters: FuelFilterParams): { whereSql: string; args: (string | number)[] } {
  const clauses: string[] = [];
  const args: (string | number)[] = [];

  if (filters.vehicleNo) {
    clauses.push('vehicle_no = ?');
    args.push(filters.vehicleNo);
  }
  if (filters.startDate) {
    clauses.push('fill_date >= ?');
    args.push(filters.startDate);
  }
  if (filters.endDate) {
    clauses.push('fill_date <= ?');
    args.push(filters.endDate);
  }
  if (filters.petrolShop) {
    clauses.push('petrol_shop = ?');
    args.push(filters.petrolShop);
  }
  if (filters.search) {
    const like = `%${filters.search}%`;
    clauses.push('(vehicle_no LIKE ? OR slip_no LIKE ? OR petrol_shop LIKE ? OR location LIKE ? OR remark LIKE ?)');
    args.push(like, like, like, like, like);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    args,
  };
}

function parseTripLogsJson(raw: unknown): DailyTripLog[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: DailyTripLog[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).date === 'string' &&
        Number.isFinite(Number((item as Record<string, unknown>).km))
      ) {
        const rec = item as Record<string, unknown>;
        const log: DailyTripLog = {
          date: String(rec.date),
          km: Number(rec.km),
        };
        if (rec.start_odo !== undefined && rec.start_odo !== null && Number.isFinite(Number(rec.start_odo))) {
          log.start_odo = Number(rec.start_odo);
        }
        if (rec.end_odo !== undefined && rec.end_odo !== null && Number.isFinite(Number(rec.end_odo))) {
          log.end_odo = Number(rec.end_odo);
        }
        out.push(log);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mapFuelRow(
  row: Record<string, unknown>
): ExportFuelEntry & {
  slip_filename: string | null;
  entry_mode: EntryMode;
  trip_logs: DailyTripLog[];
  created_at: string;
  updated_at: string;
} {
  const entryMode: EntryMode = String(row.entry_mode ?? '') === 'daily_trips' ? 'daily_trips' : 'odometer';
  const tripLogs = parseTripLogsJson(row.trip_logs_json);
  return {
    id: Number(row.id),
    vehicle_no: String(row.vehicle_no),
    slip_no: String(row.slip_no),
    fill_date: String(row.fill_date),
    start_odo: Number(row.start_odo),
    end_odo: Number(row.end_odo),
    total_km: Number(row.total_km),
    liter_amount_mmk: Number(row.liter_amount_mmk),
    total_amount_mmk: Number(row.total_amount_mmk),
    total_liters: Number(row.total_liters),
    petrol_shop: String(row.petrol_shop),
    location: String(row.location),
    remark: String(row.remark ?? ''),
    has_slip: Number(row.has_slip ?? 0),
    slip_filename: row.slip_filename ? String(row.slip_filename) : null,
    entry_mode: entryMode,
    trip_logs: tripLogs,
    created_by_name: String(row.created_by_name ?? ''),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function computeVehicleSummaries(
  entries: ExportFuelEntry[]
): (ExportVehicleSummary & { last_end_odo: number; last_petrol_shop: string })[] {
  const byVehicle = new Map<
    string,
    {
      vehicle_no: string;
      entry_count: number;
      total_km: number;
      total_liters: number;
      total_amount_mmk: number;
      last_fill_date: string;
      last_end_odo: number;
      last_petrol_shop: string;
    }
  >();

  for (const e of entries) {
    const existing = byVehicle.get(e.vehicle_no);
    if (!existing) {
      byVehicle.set(e.vehicle_no, {
        vehicle_no: e.vehicle_no,
        entry_count: 1,
        total_km: e.total_km,
        total_liters: e.total_liters,
        total_amount_mmk: e.total_amount_mmk,
        last_fill_date: e.fill_date,
        last_end_odo: e.end_odo,
        last_petrol_shop: e.petrol_shop,
      });
    } else {
      existing.entry_count += 1;
      existing.total_km += e.total_km;
      existing.total_liters += e.total_liters;
      existing.total_amount_mmk += e.total_amount_mmk;
      if (
        e.fill_date > existing.last_fill_date ||
        (e.fill_date === existing.last_fill_date && e.end_odo > existing.last_end_odo)
      ) {
        existing.last_fill_date = e.fill_date;
        existing.last_end_odo = e.end_odo;
        existing.last_petrol_shop = e.petrol_shop;
      }
    }
  }

  return Array.from(byVehicle.values())
    .map((v) => ({
      ...v,
      total_km: Number(v.total_km.toFixed(2)),
      total_liters: Number(v.total_liters.toFixed(2)),
      total_amount_mmk: Math.round(v.total_amount_mmk),
      avg_km_per_liter: v.total_liters > 0 ? Number((v.total_km / v.total_liters).toFixed(2)) : 0,
      cost_per_km_mmk: v.total_km > 0 ? Math.round(v.total_amount_mmk / v.total_km) : 0,
    }))
    .sort((a, b) => b.total_amount_mmk - a.total_amount_mmk);
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Basic security headers (do not set X-Frame-Options so preview iframes work)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Ensure Turso/libSQL schema is initialized on first API request (works in serverless & Node)
  app.use('/api', async (_req, res, next) => {
    try {
      await initDatabase();
      next();
    } catch (err) {
      console.error('Database initialization error:', err);
      res.status(500).json({ error: 'Database connection failed. Check TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Auth Status & First-Run Setup
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    try {
      const db = getDb();
      const adminCheck = await db.execute(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`);
      const adminCount = Number(adminCheck.rows[0]?.cnt ?? 0);
      const hasEnvAdminPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());

      res.json({
        needsAdminSetup: adminCount === 0 && !hasEnvAdminPasscode,
        hasEnvAdminPasscode,
        dbMode: getDbMode(),
        isVercelWithoutTurso: isVercelWithoutTurso(),
      });
    } catch (err) {
      console.error('Auth status error:', err);
      res.status(500).json({ error: 'Database status check failed.' });
    }
  });

  app.post('/api/auth/setup-admin', async (req: Request, res: Response) => {
    try {
      if (process.env.ADMIN_PASSCODE?.trim()) {
        res.status(403).json({ error: 'Admin passcode is managed via server environment.' });
        return;
      }

      const db = getDb();
      const existing = await db.execute(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`);
      if (Number(existing.rows[0]?.cnt ?? 0) > 0) {
        res.status(403).json({ error: 'Administrator account has already been initialized.' });
        return;
      }

      const username = validateUsername(req.body?.username ?? 'admin');
      const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
      const password = validatePasswordStrength(req.body?.password);

      if (!username) {
        res.status(400).json({ error: 'Username must be 3-32 characters (letters, numbers, ., _, -).' });
        return;
      }
      if (!fullName || fullName.length > 80) {
        res.status(400).json({ error: 'Full name is required (max 80 characters).' });
        return;
      }
      if (!password) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const now = new Date().toISOString();
      const passwordHash = hashPassword(password);

      const insertRes = await db.execute({
        sql: `INSERT INTO users (username, full_name, password_hash, role, is_active, created_at, updated_at)
              SELECT ?, ?, ?, 'admin', 1, ?, ?
              WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')`,
        args: [username, fullName, passwordHash, now, now],
      });

      if (insertRes.rowsAffected === 0) {
        res.status(403).json({ error: 'Administrator account was already created.' });
        return;
      }

      const userRow = await db.execute({
        sql: `SELECT id, username, full_name, role, is_active FROM users WHERE username = ?`,
        args: [username],
      });

      const user = userRow.rows[0];
      const userId = Number(user.id);
      const session = await createSession(userId);

      await logActivity({
        userId,
        username,
        userRole: 'admin',
        action: 'ADMIN_SETUP',
        entityType: 'user',
        entityId: userId,
        details: `Initial administrator account "${username}" created and signed in.`,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: userId,
          username: String(user.username),
          full_name: String(user.full_name),
          role: 'admin',
        },
        dbMode: getDbMode(),
      });
    } catch (err) {
      console.error('Admin setup error:', err);
      res.status(500).json({ error: 'Failed to create administrator account.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const username = validateUsername(req.body?.username);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const ip = getClientIp(req);

      if (!username || !password) {
        res.status(400).json({ error: 'Username and password are required.' });
        return;
      }

      const db = getDb();
      const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();

      if (envAdminPasscode && username === 'admin' && verifyPlaintextConstantTime(password, envAdminPasscode)) {
        const existingAdmin = await db.execute({
          sql: `SELECT id, username, full_name, role, is_active FROM users WHERE username = 'admin'`,
          args: [],
        });

        let adminId: number;
        let fullName = 'System Administrator';
        if (existingAdmin.rows.length === 0) {
          const now = new Date().toISOString();
          const ins = await db.execute({
            sql: `INSERT INTO users (username, full_name, password_hash, role, is_active, created_at, updated_at)
                  VALUES ('admin', ?, ?, 'admin', 1, ?, ?)`,
            args: [fullName, hashPassword(envAdminPasscode), now, now],
          });
          adminId = Number(ins.lastInsertRowid);
        } else {
          adminId = Number(existingAdmin.rows[0].id);
          fullName = String(existingAdmin.rows[0].full_name);
        }

        const session = await createSession(adminId);
        await logActivity({
          userId: adminId,
          username: 'admin',
          userRole: 'admin',
          action: 'LOGIN_SUCCESS',
          entityType: 'session',
          details: 'Admin signed in via configured environment passcode.',
          ipAddress: ip,
        });

        res.json({
          token: session.token,
          expiresAt: session.expiresAt,
          user: { id: adminId, username: 'admin', full_name: fullName, role: 'admin' },
          dbMode: getDbMode(),
        });
        return;
      }

      const userRes = await db.execute({
        sql: `SELECT id, username, full_name, password_hash, role, is_active FROM users WHERE username = ?`,
        args: [username],
      });

      if (userRes.rows.length === 0) {
        await logActivity({
          username,
          userRole: 'unknown',
          action: 'LOGIN_FAILED',
          entityType: 'session',
          details: `Failed login attempt for unknown username "${username}".`,
          ipAddress: ip,
        });
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const row = userRes.rows[0];
      const userId = Number(row.id);
      const role = normalizeUserRole(row.role);

      if (Number(row.is_active) !== 1) {
        await logActivity({
          userId,
          username,
          userRole: role,
          action: 'LOGIN_BLOCKED',
          entityType: 'session',
          details: `Disabled account "${username}" attempted to sign in.`,
          ipAddress: ip,
        });
        res.status(403).json({ error: 'This account has been disabled. Contact an administrator.' });
        return;
      }

      const valid = verifyPassword(password, String(row.password_hash));
      if (!valid) {
        await logActivity({
          userId,
          username,
          userRole: role,
          action: 'LOGIN_FAILED',
          entityType: 'session',
          details: `Incorrect password attempt for "${username}".`,
          ipAddress: ip,
        });
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const session = await createSession(userId);
      await logActivity({
        userId,
        username,
        userRole: role,
        action: 'LOGIN_SUCCESS',
        entityType: 'session',
        details: `User "${username}" (${role}) signed in.`,
        ipAddress: ip,
      });

      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: userId,
          username: String(row.username),
          full_name: String(row.full_name),
          role,
        },
        dbMode: getDbMode(),
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Sign-in failed due to a server error.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      if (req.sessionTokenHash) {
        await deleteSessionByHash(req.sessionTokenHash);
      }
      if (req.user) {
        await logActivity({
          userId: req.user.id,
          username: req.user.username,
          userRole: req.user.role,
          action: 'LOGOUT',
          entityType: 'session',
          details: `User "${req.user.username}" signed out.`,
          ipAddress: getClientIp(req),
        });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      res.status(500).json({ error: 'Sign-out failed.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({
      user: req.user,
      dbMode: getDbMode(),
      isVercelWithoutTurso: isVercelWithoutTurso(),
    });
  });

  // ---------------------------------------------------------------------------
  // Dashboard & Vehicle Details (Both Admin and User roles)
  // ---------------------------------------------------------------------------
  app.get('/api/dashboard', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const filters = parseFilters(req.query);
      const { whereSql, args } = buildWhereClause(filters);

      const entriesRes = await db.execute({
        sql: `SELECT id, vehicle_no, slip_no, fill_date, start_odo, end_odo, total_km,
                     liter_amount_mmk, total_amount_mmk, total_liters, petrol_shop,
                     location, remark, has_slip, slip_filename, entry_mode, trip_logs_json,
                     created_by_name, created_at, updated_at
              FROM fuel_entries
              ${whereSql}
              ORDER BY fill_date DESC, id DESC`,
        args,
      });

      const entries = entriesRes.rows.map((r) => mapFuelRow(r as unknown as Record<string, unknown>));
      const vehicles = computeVehicleSummaries(entries);

      const totalKm = entries.reduce((acc, e) => acc + e.total_km, 0);
      const totalLiters = entries.reduce((acc, e) => acc + e.total_liters, 0);
      const totalAmountMmk = entries.reduce((acc, e) => acc + e.total_amount_mmk, 0);

      const monthMap = new Map<
        string,
        { month: string; total_km: number; total_liters: number; total_amount_mmk: number; count: number }
      >();
      for (const e of entries) {
        const month = e.fill_date.slice(0, 7);
        const cur = monthMap.get(month) ?? {
          month,
          total_km: 0,
          total_liters: 0,
          total_amount_mmk: 0,
          count: 0,
        };
        cur.total_km += e.total_km;
        cur.total_liters += e.total_liters;
        cur.total_amount_mmk += e.total_amount_mmk;
        cur.count += 1;
        monthMap.set(month, cur);
      }
      const monthlyTrend = Array.from(monthMap.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((m) => ({
          ...m,
          total_km: Number(m.total_km.toFixed(1)),
          total_liters: Number(m.total_liters.toFixed(2)),
          total_amount_mmk: Math.round(m.total_amount_mmk),
        }));

      const distinctVehiclesRes = await db.execute(
        `SELECT DISTINCT vehicle_no FROM fuel_entries ORDER BY vehicle_no ASC`
      );
      const distinctShopsRes = await db.execute(
        `SELECT DISTINCT petrol_shop FROM fuel_entries ORDER BY petrol_shop ASC`
      );

      res.json({
        kpis: {
          totalVehicles: vehicles.length,
          totalEntries: entries.length,
          totalKm: Number(totalKm.toFixed(1)),
          totalLiters: Number(totalLiters.toFixed(2)),
          totalAmountMmk: Math.round(totalAmountMmk),
          avgKmPerLiter: totalLiters > 0 ? Number((totalKm / totalLiters).toFixed(2)) : 0,
          avgCostPerKm: totalKm > 0 ? Math.round(totalAmountMmk / totalKm) : 0,
        },
        vehicles,
        entries,
        monthlyTrend,
        filterOptions: {
          vehicles: distinctVehiclesRes.rows.map((r) => String(r.vehicle_no)),
          petrolShops: distinctShopsRes.rows.map((r) => String(r.petrol_shop)),
        },
      });
    } catch (err) {
      console.error('Dashboard fetch error:', err);
      res.status(500).json({ error: 'Failed to load dashboard metrics.' });
    }
  });

  app.get('/api/vehicles/:vehicleNo', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const vehicleNo = decodeURIComponent(String(req.params.vehicleNo || '')).trim().toUpperCase();
      if (!vehicleNo || vehicleNo.length > 40) {
        res.status(400).json({ error: 'Invalid vehicle number.' });
        return;
      }

      const db = getDb();
      const entriesRes = await db.execute({
        sql: `SELECT id, vehicle_no, slip_no, fill_date, start_odo, end_odo, total_km,
                     liter_amount_mmk, total_amount_mmk, total_liters, petrol_shop,
                     location, remark, has_slip, slip_filename, entry_mode, trip_logs_json,
                     created_by_name, created_at, updated_at
              FROM fuel_entries
              WHERE vehicle_no = ?
              ORDER BY fill_date DESC, id DESC`,
        args: [vehicleNo],
      });

      const entries = entriesRes.rows.map((r) => mapFuelRow(r as unknown as Record<string, unknown>));
      const summaries = computeVehicleSummaries(entries);

      res.json({
        vehicleNo,
        summary: summaries[0] ?? {
          vehicle_no: vehicleNo,
          entry_count: 0,
          total_km: 0,
          total_liters: 0,
          total_amount_mmk: 0,
          avg_km_per_liter: 0,
          cost_per_km_mmk: 0,
          last_fill_date: '',
          last_end_odo: 0,
          last_petrol_shop: '',
        },
        entries,
      });
    } catch (err) {
      console.error('Vehicle details error:', err);
      res.status(500).json({ error: 'Failed to load vehicle details.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Fuel Entries CRUD & Slip Image Streaming
  // ---------------------------------------------------------------------------
  app.get('/api/entries/:id/slip', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid entry ID.' });
        return;
      }

      const db = getDb();
      const result = await db.execute({
        sql: `SELECT slip_mime, slip_data_b64, slip_filename FROM fuel_entries WHERE id = ? AND has_slip = 1`,
        args: [id],
      });

      if (result.rows.length === 0 || !result.rows[0].slip_data_b64) {
        res.status(404).json({ error: 'Slip image not found.' });
        return;
      }

      const mime = String(result.rows[0].slip_mime || 'image/jpeg');
      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const safeMime = allowedMimes.includes(mime) ? mime : 'image/jpeg';
      const buf = Buffer.from(String(result.rows[0].slip_data_b64), 'base64');

      res.setHeader('Content-Type', safeMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch (err) {
      console.error('Slip fetch error:', err);
      res.status(500).json({ error: 'Failed to load fuel slip.' });
    }
  });

  app.post('/api/entries', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const parsed = validateFuelEntryPayload((req.body ?? {}) as Record<string, unknown>);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      let hasSlip = 0;
      let slipFilename: string | null = null;
      let slipMime: string | null = null;
      let slipB64: string | null = null;

      if (req.body?.slip_data_url) {
        const slipCheck = validateSlipImage(req.body.slip_data_url, req.body.slip_filename);
        if (!slipCheck.ok) {
          res.status(400).json({ error: slipCheck.error });
          return;
        }
        hasSlip = 1;
        slipFilename = slipCheck.slip.filename;
        slipMime = slipCheck.slip.mime;
        slipB64 = slipCheck.slip.base64;
      }

      const db = getDb();
      const now = new Date().toISOString();
      const d = parsed.data;
      const actor = req.user!;

      const ins = await db.execute({
        sql: `INSERT INTO fuel_entries (
                vehicle_no, slip_no, fill_date, start_odo, end_odo, total_km,
                liter_amount_mmk, total_amount_mmk, total_liters, petrol_shop,
                location, remark, has_slip, slip_filename, slip_mime, slip_data_b64,
                entry_mode, trip_logs_json,
                created_by_id, created_by_name, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          d.vehicle_no,
          d.slip_no,
          d.fill_date,
          d.start_odo,
          d.end_odo,
          d.total_km,
          d.liter_amount_mmk,
          d.total_amount_mmk,
          d.total_liters,
          d.petrol_shop,
          d.location,
          d.remark,
          hasSlip,
          slipFilename,
          slipMime,
          slipB64,
          d.entry_mode,
          d.trip_logs_json,
          actor.id,
          actor.full_name,
          now,
          now,
        ],
      });

      const entryId = Number(ins.lastInsertRowid);

      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'ENTRY_CREATED',
        entityType: 'fuel_entry',
        entityId: entryId,
        details: `Added fuel entry for ${d.vehicle_no} (Slip: ${d.slip_no}, ${d.total_km} km${d.entry_mode === 'daily_trips' ? ` across ${d.trip_logs.length} trips` : ''}, ${d.total_liters.toFixed(2)} L, ${Math.round(d.total_amount_mmk).toLocaleString()} MMK${hasSlip ? ', Slip Attached' : ''}).`,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ id: entryId, ...d, has_slip: hasSlip, slip_filename: slipFilename });
    } catch (err) {
      console.error('Create entry error:', err);
      res.status(500).json({ error: 'Failed to save fuel entry.' });
    }
  });

  app.put('/api/entries/:id', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid entry ID.' });
        return;
      }

      const parsed = validateFuelEntryPayload((req.body ?? {}) as Record<string, unknown>);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const db = getDb();
      const existingRes = await db.execute({
        sql: `SELECT id, has_slip, slip_filename, slip_mime, slip_data_b64 FROM fuel_entries WHERE id = ?`,
        args: [id],
      });

      if (existingRes.rows.length === 0) {
        res.status(404).json({ error: 'Fuel entry not found.' });
        return;
      }

      let hasSlip = Number(existingRes.rows[0].has_slip ?? 0);
      let slipFilename: string | null = existingRes.rows[0].slip_filename
        ? String(existingRes.rows[0].slip_filename)
        : null;
      let slipMime: string | null = existingRes.rows[0].slip_mime
        ? String(existingRes.rows[0].slip_mime)
        : null;
      let slipB64: string | null = existingRes.rows[0].slip_data_b64
        ? String(existingRes.rows[0].slip_data_b64)
        : null;

      if (req.body?.remove_slip === true) {
        hasSlip = 0;
        slipFilename = null;
        slipMime = null;
        slipB64 = null;
      } else if (req.body?.slip_data_url) {
        const slipCheck = validateSlipImage(req.body.slip_data_url, req.body.slip_filename);
        if (!slipCheck.ok) {
          res.status(400).json({ error: slipCheck.error });
          return;
        }
        hasSlip = 1;
        slipFilename = slipCheck.slip.filename;
        slipMime = slipCheck.slip.mime;
        slipB64 = slipCheck.slip.base64;
      }

      const now = new Date().toISOString();
      const d = parsed.data;
      const actor = req.user!;

      await db.execute({
        sql: `UPDATE fuel_entries
              SET vehicle_no = ?, slip_no = ?, fill_date = ?, start_odo = ?, end_odo = ?,
                  total_km = ?, liter_amount_mmk = ?, total_amount_mmk = ?, total_liters = ?,
                  petrol_shop = ?, location = ?, remark = ?,
                  has_slip = ?, slip_filename = ?, slip_mime = ?, slip_data_b64 = ?,
                  entry_mode = ?, trip_logs_json = ?,
                  updated_at = ?
              WHERE id = ?`,
        args: [
          d.vehicle_no,
          d.slip_no,
          d.fill_date,
          d.start_odo,
          d.end_odo,
          d.total_km,
          d.liter_amount_mmk,
          d.total_amount_mmk,
          d.total_liters,
          d.petrol_shop,
          d.location,
          d.remark,
          hasSlip,
          slipFilename,
          slipMime,
          slipB64,
          d.entry_mode,
          d.trip_logs_json,
          now,
          id,
        ],
      });

      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'ENTRY_UPDATED',
        entityType: 'fuel_entry',
        entityId: id,
        details: `Updated fuel entry #${id} for ${d.vehicle_no} (Slip: ${d.slip_no}, ${d.total_km} km, ${Math.round(d.total_amount_mmk).toLocaleString()} MMK).`,
        ipAddress: getClientIp(req),
      });

      res.json({ id, ...d, has_slip: hasSlip, slip_filename: slipFilename });
    } catch (err) {
      console.error('Update entry error:', err);
      res.status(500).json({ error: 'Failed to update fuel entry.' });
    }
  });

  app.delete('/api/entries/:id', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid entry ID.' });
        return;
      }

      const db = getDb();
      const existing = await db.execute({
        sql: `SELECT vehicle_no, slip_no, total_amount_mmk FROM fuel_entries WHERE id = ?`,
        args: [id],
      });

      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Fuel entry not found.' });
        return;
      }

      const row = existing.rows[0];
      await db.execute({ sql: `DELETE FROM fuel_entries WHERE id = ?`, args: [id] });

      const actor = req.user!;
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'ENTRY_DELETED',
        entityType: 'fuel_entry',
        entityId: id,
        details: `Deleted fuel entry #${id} (${String(row.vehicle_no)}, Slip: ${String(row.slip_no)}, ${Math.round(Number(row.total_amount_mmk)).toLocaleString()} MMK).`,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete entry error:', err);
      res.status(500).json({ error: 'Failed to delete fuel entry.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Reports: Excel Export & Print Audit (Both Admin and User roles)
  // ---------------------------------------------------------------------------
  app.get('/api/reports/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const filters = parseFilters(req.query);
      const { whereSql, args } = buildWhereClause(filters);

      const entriesRes = await db.execute({
        sql: `SELECT id, vehicle_no, slip_no, fill_date, start_odo, end_odo, total_km,
                     liter_amount_mmk, total_amount_mmk, total_liters, petrol_shop,
                     location, remark, has_slip, slip_filename, entry_mode, trip_logs_json,
                     created_by_name, created_at, updated_at
              FROM fuel_entries
              ${whereSql}
              ORDER BY fill_date DESC, id DESC`,
        args,
      });

      const rawReportType = typeof req.query.reportType === 'string' ? req.query.reportType.trim().toLowerCase() : 'all';
      const reportType: ReportType =
        rawReportType === 'summary' || rawReportType === 'details' ? rawReportType : 'all';

      const entries = entriesRes.rows.map((r) => mapFuelRow(r as unknown as Record<string, unknown>));
      const summaries = computeVehicleSummaries(entries);
      const actor = req.user!;

      const buffer = await generateFuelReportWorkbook({
        entries,
        summaries,
        filters,
        generatedBy: `${actor.full_name} (${actor.username})`,
        reportType,
      });

      const reportTypeLabel =
        reportType === 'summary'
          ? 'Summary Report'
          : reportType === 'details'
            ? 'Details Report'
            : 'Summary & Details Report';

      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'REPORT_EXPORTED_EXCEL',
        entityType: 'report',
        details: `Exported Excel ${reportTypeLabel} (${entries.length} records, ${summaries.length} vehicles${filters.vehicleNo ? `, Vehicle: ${filters.vehicleNo}` : ''}).`,
        ipAddress: getClientIp(req),
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      const vehicleTag = filters.vehicleNo ? `_${filters.vehicleNo.replace(/[^A-Z0-9-]/g, '')}` : '_AllFleet';
      const typeTag =
        reportType === 'summary'
          ? 'SummaryReport'
          : reportType === 'details'
            ? 'DetailsReport'
            : 'Report';
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="FleetFuel_${typeTag}${vehicleTag}_${dateTag}.xlsx"`);
      res.send(buffer);
    } catch (err) {
      console.error('Excel export error:', err);
      res.status(500).json({ error: 'Failed to generate Excel report.' });
    }
  });

  app.post('/api/reports/log-print', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const actor = req.user!;
      const scope = typeof req.body?.scope === 'string' ? req.body.scope.slice(0, 200) : 'Fuel Report';
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'REPORT_PRINTED_A4',
        entityType: 'report',
        details: `Printed / exported report (${scope}).`,
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Print log error:', err);
      res.status(500).json({ error: 'Failed to record print log.' });
    }
  });

  // ---------------------------------------------------------------------------
  // User Management (Admin Only)
  // ---------------------------------------------------------------------------
  app.get('/api/users', requireAuth, requireAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const result = await db.execute(`
        SELECT id, username, full_name, role, is_active, created_at, updated_at
        FROM users
        ORDER BY CASE role WHEN 'admin' THEN 1 WHEN 'super_user' THEN 2 ELSE 3 END, username ASC
      `);
      res.json({
        users: result.rows.map((r) => ({
          id: Number(r.id),
          username: String(r.username),
          full_name: String(r.full_name),
          role: normalizeUserRole(r.role),
          is_active: Number(r.is_active) === 1,
          created_at: String(r.created_at),
          updated_at: String(r.updated_at),
        })),
      });
    } catch (err) {
      console.error('List users error:', err);
      res.status(500).json({ error: 'Failed to load users.' });
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const username = validateUsername(req.body?.username);
      const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
      const password = validatePasswordStrength(req.body?.password);
      const rawRole = req.body?.role ?? 'user';
      if (!isValidUserRole(rawRole)) {
        res.status(400).json({ error: 'Invalid menu permission role.' });
        return;
      }
      const role = rawRole;

      if (!username) {
        res.status(400).json({ error: 'Username must be 3-32 characters (letters, numbers, ., _, -).' });
        return;
      }
      if (!fullName || fullName.length > 80) {
        res.status(400).json({ error: 'Full name is required (max 80 characters).' });
        return;
      }
      if (!password) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const db = getDb();
      const dup = await db.execute({ sql: `SELECT id FROM users WHERE username = ?`, args: [username] });
      if (dup.rows.length > 0) {
        res.status(409).json({ error: `Username "${username}" already exists.` });
        return;
      }

      const now = new Date().toISOString();
      const ins = await db.execute({
        sql: `INSERT INTO users (username, full_name, password_hash, role, is_active, created_at, updated_at)
              VALUES (?, ?, ?, ?, 1, ?, ?)`,
        args: [username, fullName, hashPassword(password), role, now, now],
      });

      const newUserId = Number(ins.lastInsertRowid);
      const actor = req.user!;
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: newUserId,
        details: `Created user "${username}" (${fullName}) with permission "${formatRoleLabel(role)}".`,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        id: newUserId,
        username,
        full_name: fullName,
        role,
        is_active: true,
        created_at: now,
      });
    } catch (err) {
      console.error('Create user error:', err);
      res.status(500).json({ error: 'Failed to create user.' });
    }
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const db = getDb();
      const targetRes = await db.execute({
        sql: `SELECT id, username, full_name, role, is_active FROM users WHERE id = ?`,
        args: [id],
      });

      if (targetRes.rows.length === 0) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const target = targetRes.rows[0];
      const nextFullName =
        typeof req.body?.full_name === 'string' && req.body.full_name.trim()
          ? req.body.full_name.trim().slice(0, 80)
          : String(target.full_name);
      if (req.body?.role !== undefined && !isValidUserRole(req.body.role)) {
        res.status(400).json({ error: 'Invalid menu permission role.' });
        return;
      }
      const nextRole =
        req.body?.role !== undefined ? req.body.role : normalizeUserRole(target.role);
      const nextActive =
        typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : Number(target.is_active);
      const newPassword = req.body?.password ? validatePasswordStrength(req.body.password) : null;

      if (req.body?.password && !newPassword) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }

      if (String(target.role) === 'admin' && (nextRole !== 'admin' || nextActive === 0)) {
        const activeAdmins = await db.execute(
          `SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1`
        );
        if (Number(activeAdmins.rows[0]?.cnt ?? 0) <= 1) {
          res.status(400).json({ error: 'Cannot demote or disable the last active administrator.' });
          return;
        }
      }

      const now = new Date().toISOString();
      if (newPassword) {
        await db.execute({
          sql: `UPDATE users SET full_name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
          args: [nextFullName, nextRole, nextActive, hashPassword(newPassword), now, id],
        });
      } else {
        await db.execute({
          sql: `UPDATE users SET full_name = ?, role = ?, is_active = ?, updated_at = ? WHERE id = ?`,
          args: [nextFullName, nextRole, nextActive, now, id],
        });
      }

      if (nextActive === 0) {
        await db.execute({ sql: `DELETE FROM sessions WHERE user_id = ?`, args: [id] });
      }

      const actor = req.user!;
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: id,
        details: `Updated user "${String(target.username)}": role=${nextRole}, active=${nextActive === 1}${newPassword ? ', password reset' : ''}.`,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Update user error:', err);
      res.status(500).json({ error: 'Failed to update user.' });
    }
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const actor = req.user!;
      if (id === actor.id) {
        res.status(400).json({ error: 'You cannot delete your own active account.' });
        return;
      }

      const db = getDb();
      const targetRes = await db.execute({ sql: `SELECT username, role FROM users WHERE id = ?`, args: [id] });
      if (targetRes.rows.length === 0) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const targetUsername = String(targetRes.rows[0].username);
      await db.execute({ sql: `DELETE FROM sessions WHERE user_id = ?`, args: [id] });
      await db.execute({ sql: `DELETE FROM users WHERE id = ?`, args: [id] });

      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'USER_DELETED',
        entityType: 'user',
        entityId: id,
        details: `Deleted user "${targetUsername}".`,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete user error:', err);
      res.status(500).json({ error: 'Failed to delete user.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Activity Logs (Admin Only)
  // ---------------------------------------------------------------------------
  app.get('/api/logs', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const clauses: string[] = [];
      const args: (string | number)[] = [];

      if (action) {
        clauses.push('action = ?');
        args.push(action);
      }
      if (search) {
        const like = `%${search}%`;
        clauses.push('(username LIKE ? OR details LIKE ? OR entity_type LIKE ?)');
        args.push(like, like, like);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const result = await db.execute({
        sql: `SELECT id, user_id, username, user_role, action, entity_type, entity_id, details, ip_address, created_at
              FROM activity_logs
              ${whereSql}
              ORDER BY id DESC
              LIMIT 500`,
        args,
      });

      const actionsRes = await db.execute(`SELECT DISTINCT action FROM activity_logs ORDER BY action ASC`);

      res.json({
        logs: result.rows.map((r) => ({
          id: Number(r.id),
          user_id: r.user_id !== null ? Number(r.user_id) : null,
          username: String(r.username),
          user_role: String(r.user_role),
          action: String(r.action),
          entity_type: String(r.entity_type),
          entity_id: r.entity_id !== null ? String(r.entity_id) : null,
          details: String(r.details),
          ip_address: String(r.ip_address ?? ''),
          created_at: String(r.created_at),
        })),
        actionOptions: actionsRes.rows.map((r) => String(r.action)),
      });
    } catch (err) {
      console.error('Audit logs fetch error:', err);
      res.status(500).json({ error: 'Failed to load activity logs.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Vehicle Standard Consumption Setup (vehicle_profiles)
  // ---------------------------------------------------------------------------
  app.get('/api/vehicle-profiles', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const result = await db.execute(`
        SELECT id, vehicle_no, vehicle_category, vehicle_type, engine_power, standard_km_per_liter,
               fuel_type, remark, created_at, updated_at
        FROM vehicle_profiles
        ORDER BY vehicle_no ASC
      `);
      res.json({
        profiles: result.rows.map((r) => ({
          id: Number(r.id),
          vehicle_no: String(r.vehicle_no),
          vehicle_category: normalizeVehicleCategory(r.vehicle_category),
          vehicle_type: String(r.vehicle_type),
          engine_power: String(r.engine_power),
          standard_km_per_liter: Number(r.standard_km_per_liter),
          fuel_type: String(r.fuel_type ?? ''),
          remark: String(r.remark ?? ''),
          created_at: String(r.created_at),
          updated_at: String(r.updated_at),
        })),
      });
    } catch (err) {
      console.error('List vehicle profiles error:', err);
      res.status(500).json({ error: 'Failed to load vehicle setup profiles.' });
    }
  });

  app.post('/api/vehicle-profiles', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const parsed = validateVehicleProfilePayload((req.body ?? {}) as Record<string, unknown>);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const db = getDb();
      const d = parsed.data;
      const now = new Date().toISOString();
      const actor = req.user!;

      const existing = await db.execute({
        sql: `SELECT id FROM vehicle_profiles WHERE vehicle_no = ?`,
        args: [d.vehicle_no],
      });

      if (existing.rows.length > 0) {
        const existingId = Number(existing.rows[0].id);
        await db.execute({
          sql: `UPDATE vehicle_profiles
                SET vehicle_category = ?, vehicle_type = ?, engine_power = ?, standard_km_per_liter = ?,
                    fuel_type = ?, remark = ?, updated_at = ?
                WHERE id = ?`,
          args: [
            d.vehicle_category,
            d.vehicle_type,
            d.engine_power,
            d.standard_km_per_liter,
            d.fuel_type,
            d.remark,
            now,
            existingId,
          ],
        });

        await logActivity({
          userId: actor.id,
          username: actor.username,
          userRole: actor.role,
          action: 'VEHICLE_PROFILE_UPDATED',
          entityType: 'vehicle_profile',
          entityId: existingId,
          details: `Updated vehicle setup for ${d.vehicle_no} (${d.vehicle_category}, ${d.vehicle_type}, ${d.engine_power}, ${d.standard_km_per_liter} km/L).`,
          ipAddress: getClientIp(req),
        });

        res.json({ id: existingId, ...d, updated_at: now });
        return;
      }

      const ins = await db.execute({
        sql: `INSERT INTO vehicle_profiles (
                vehicle_no, vehicle_category, vehicle_type, engine_power, standard_km_per_liter,
                fuel_type, remark, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          d.vehicle_no,
          d.vehicle_category,
          d.vehicle_type,
          d.engine_power,
          d.standard_km_per_liter,
          d.fuel_type,
          d.remark,
          now,
          now,
        ],
      });

      const id = Number(ins.lastInsertRowid);
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'VEHICLE_PROFILE_CREATED',
        entityType: 'vehicle_profile',
        entityId: id,
        details: `Created vehicle setup for ${d.vehicle_no} (${d.vehicle_category}, ${d.vehicle_type}, ${d.engine_power}, ${d.standard_km_per_liter} km/L).`,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ id, ...d, created_at: now, updated_at: now });
    } catch (err) {
      console.error('Create vehicle profile error:', err);
      res.status(500).json({ error: 'Failed to save vehicle setup profile.' });
    }
  });

  app.put('/api/vehicle-profiles/:id', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid vehicle profile ID.' });
        return;
      }

      const parsed = validateVehicleProfilePayload((req.body ?? {}) as Record<string, unknown>);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const db = getDb();
      const existing = await db.execute({ sql: `SELECT id FROM vehicle_profiles WHERE id = ?`, args: [id] });
      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Vehicle profile not found.' });
        return;
      }

      const d = parsed.data;
      const dup = await db.execute({
        sql: `SELECT id FROM vehicle_profiles WHERE vehicle_no = ? AND id != ?`,
        args: [d.vehicle_no, id],
      });
      if (dup.rows.length > 0) {
        res.status(409).json({ error: `Vehicle setup for "${d.vehicle_no}" already exists.` });
        return;
      }

      const now = new Date().toISOString();
      await db.execute({
        sql: `UPDATE vehicle_profiles
              SET vehicle_no = ?, vehicle_category = ?, vehicle_type = ?, engine_power = ?, standard_km_per_liter = ?,
                  fuel_type = ?, remark = ?, updated_at = ?
              WHERE id = ?`,
        args: [
          d.vehicle_no,
          d.vehicle_category,
          d.vehicle_type,
          d.engine_power,
          d.standard_km_per_liter,
          d.fuel_type,
          d.remark,
          now,
          id,
        ],
      });

      const actor = req.user!;
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'VEHICLE_PROFILE_UPDATED',
        entityType: 'vehicle_profile',
        entityId: id,
        details: `Updated vehicle setup for ${d.vehicle_no} (${d.vehicle_category}, ${d.vehicle_type}, ${d.engine_power}, ${d.standard_km_per_liter} km/L).`,
        ipAddress: getClientIp(req),
      });

      res.json({ id, ...d, updated_at: now });
    } catch (err) {
      console.error('Update vehicle profile error:', err);
      res.status(500).json({ error: 'Failed to update vehicle profile.' });
    }
  });

  app.delete('/api/vehicle-profiles/:id', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid vehicle profile ID.' });
        return;
      }

      const db = getDb();
      const target = await db.execute({
        sql: `SELECT vehicle_no FROM vehicle_profiles WHERE id = ?`,
        args: [id],
      });
      if (target.rows.length === 0) {
        res.status(404).json({ error: 'Vehicle profile not found.' });
        return;
      }

      const vNo = String(target.rows[0].vehicle_no);
      await db.execute({ sql: `DELETE FROM vehicle_profiles WHERE id = ?`, args: [id] });

      const actor = req.user!;
      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'VEHICLE_PROFILE_DELETED',
        entityType: 'vehicle_profile',
        entityId: id,
        details: `Deleted vehicle setup profile for ${vNo}.`,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Delete vehicle profile error:', err);
      res.status(500).json({ error: 'Failed to delete vehicle profile.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Optional Sample Fleet Data Loader (Admin Only)
  // ---------------------------------------------------------------------------
  app.post('/api/sample-data', requireAuth, requireSuperOrAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const actor = req.user!;

      let sampleReceiptB64: string | null = null;
      const candidatePaths = [
        path.resolve(process.cwd(), 'src/assets/images/sample_fuel_receipt_1796811696861.jpg'),
        path.resolve(process.cwd(), 'dist/src/assets/images/sample_fuel_receipt_1796811696861.jpg'),
      ];
      for (const candidate of candidatePaths) {
        if (fs.existsSync(candidate)) {
          sampleReceiptB64 = fs.readFileSync(candidate).toString('base64');
          break;
        }
      }

      const samples = [
        { vehicle_no: 'YGN-4K/8821', slip_no: 'DNK-260114', fill_date: '2026-11-04', start_odo: 48120, end_odo: 48635, liter_amount_mmk: 3050, total_amount_mmk: 137250, petrol_shop: 'Denko Station #12', location: 'Hlaing Tharyar, Yangon', remark: 'City cargo delivery route', attachSlip: true },
        { vehicle_no: 'YGN-4K/8821', slip_no: 'BOC-260219', fill_date: '2026-11-15', start_odo: 48635, end_odo: 49210, liter_amount_mmk: 3080, total_amount_mmk: 154000, petrol_shop: 'BOC Fuel Mart', location: 'Mingaladon, Yangon', remark: 'Bago warehouse round trip', attachSlip: true },
        { vehicle_no: 'YGN-4K/8821', slip_no: 'MAX-260301', fill_date: '2026-12-01', start_odo: 49210, end_odo: 49748, liter_amount_mmk: 3100, total_amount_mmk: 145700, petrol_shop: 'Max Energy Station', location: 'Insein Road, Yangon', remark: 'Full tank refill before audit', attachSlip: true },
        { vehicle_no: 'MDY-7G/3419', slip_no: 'PTP-260188', fill_date: '2026-11-08', start_odo: 82400, end_odo: 83060, liter_amount_mmk: 3120, total_amount_mmk: 187200, petrol_shop: 'PT Power Highway', location: 'Pyigyidagun, Mandalay', remark: 'Expressway trunk line', attachSlip: true },
        { vehicle_no: 'MDY-7G/3419', slip_no: 'DNK-260244', fill_date: '2026-11-22', start_odo: 83060, end_odo: 83685, liter_amount_mmk: 3150, total_amount_mmk: 173250, petrol_shop: 'Denko Express Hub', location: 'Meiktila Junction', remark: 'Heavy load return haul', attachSlip: false },
        { vehicle_no: 'MDY-7G/3419', slip_no: 'BOC-260318', fill_date: '2026-12-04', start_odo: 83685, end_odo: 84320, liter_amount_mmk: 3140, total_amount_mmk: 182120, petrol_shop: 'BOC Station #04', location: 'Chanayethazan, Mandalay', remark: 'Scheduled depot refill', attachSlip: true },
        { vehicle_no: 'YGN-9M/5102', slip_no: 'MAX-260172', fill_date: '2026-11-11', start_odo: 31050, end_odo: 31540, liter_amount_mmk: 2980, total_amount_mmk: 119200, petrol_shop: 'Max Energy Station', location: 'South Dagon, Yangon', remark: '92 Octane regular fill', attachSlip: true },
        { vehicle_no: 'YGN-9M/5102', slip_no: 'DNK-260290', fill_date: '2026-11-28', start_odo: 31540, end_odo: 32018, liter_amount_mmk: 3010, total_amount_mmk: 114380, petrol_shop: 'Denko Station #07', location: 'Thingangyun, Yangon', remark: 'Sales supervision rounds', attachSlip: false },
        { vehicle_no: 'YGN-9M/5102', slip_no: 'PTP-260330', fill_date: '2026-12-06', start_odo: 32018, end_odo: 32510, liter_amount_mmk: 3020, total_amount_mmk: 120800, petrol_shop: 'PT Power City', location: 'Kamayut, Yangon', remark: 'Client visits & office errands', attachSlip: true },
        { vehicle_no: 'NPW-2D/6074', slip_no: 'BOC-260205', fill_date: '2026-11-19', start_odo: 64200, end_odo: 64940, liter_amount_mmk: 3100, total_amount_mmk: 204600, petrol_shop: 'BOC Highway Plaza', location: 'Pyinmana, Naypyidaw', remark: 'Naypyidaw to Yangon dispatch', attachSlip: true },
        { vehicle_no: 'NPW-2D/6074', slip_no: 'MAX-260345', fill_date: '2026-12-07', start_odo: 64940, end_odo: 65620, liter_amount_mmk: 3120, total_amount_mmk: 193440, petrol_shop: 'Max Energy Highway', location: '115 Miles Rest Stop', remark: 'Diesel premium highway refill', attachSlip: true },
      ];

      const now = new Date().toISOString();

      const sampleProfiles = [
        { vehicle_no: 'YGN-4K/8821', vehicle_type: 'Box Truck', engine_power: '2500 cc', standard_km_per_liter: 10.5, fuel_type: 'Diesel', remark: 'City cargo delivery' },
        { vehicle_no: 'MDY-7G/3419', vehicle_type: 'Highway Truck', engine_power: '3000 cc', standard_km_per_liter: 10.0, fuel_type: 'Premium Diesel', remark: 'Yangon-Mandalay express' },
        { vehicle_no: 'YGN-9M/5102', vehicle_type: 'Sedan', engine_power: '1500 cc', standard_km_per_liter: 12.5, fuel_type: '92 Octane', remark: 'Office & sales car' },
        { vehicle_no: 'NPW-2D/6074', vehicle_type: 'SUV', engine_power: '2400 cc', standard_km_per_liter: 11.0, fuel_type: 'Diesel', remark: 'Inter-city dispatch' },
      ];
      for (const p of sampleProfiles) {
        await db.execute({
          sql: `INSERT OR IGNORE INTO vehicle_profiles (
                  vehicle_no, vehicle_type, engine_power, standard_km_per_liter,
                  fuel_type, remark, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [p.vehicle_no, p.vehicle_type, p.engine_power, p.standard_km_per_liter, p.fuel_type, p.remark, now, now],
        });
      }

      for (const s of samples) {
        const totalKm = Number((s.end_odo - s.start_odo).toFixed(2));
        const totalLiters = Number((s.total_amount_mmk / s.liter_amount_mmk).toFixed(3));
        const hasSlip = s.attachSlip && sampleReceiptB64 ? 1 : 0;

        await db.execute({
          sql: `INSERT INTO fuel_entries (
                  vehicle_no, slip_no, fill_date, start_odo, end_odo, total_km,
                  liter_amount_mmk, total_amount_mmk, total_liters, petrol_shop,
                  location, remark, has_slip, slip_filename, slip_mime, slip_data_b64,
                  created_by_id, created_by_name, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            s.vehicle_no,
            s.slip_no,
            s.fill_date,
            s.start_odo,
            s.end_odo,
            totalKm,
            s.liter_amount_mmk,
            s.total_amount_mmk,
            totalLiters,
            s.petrol_shop,
            s.location,
            s.remark,
            hasSlip,
            hasSlip ? `${s.slip_no}.jpg` : null,
            hasSlip ? 'image/jpeg' : null,
            hasSlip ? sampleReceiptB64 : null,
            actor.id,
            actor.full_name,
            now,
            now,
          ],
        });
      }

      await logActivity({
        userId: actor.id,
        username: actor.username,
        userRole: actor.role,
        action: 'SAMPLE_DATA_LOADED',
        entityType: 'fuel_entry',
        details: `Loaded ${samples.length} sample fleet fuel transactions across 4 vehicles.`,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true, count: samples.length });
    } catch (err) {
      console.error('Sample data error:', err);
      res.status(500).json({ error: 'Failed to load sample fleet data.' });
    }
  });

  return app;
}
