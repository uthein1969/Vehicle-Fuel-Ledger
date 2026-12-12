import { createClient, type Client } from '@libsql/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let client: Client | null = null;
let databaseMode: 'turso' | 'local-libsql' = 'local-libsql';
let initPromise: Promise<void> | null = null;

const URL_ENV_KEYS = [
  'TURSO_DATABASE_URL',
  'TURSO_URL',
  'TURSO_DB_URL',
  'LIBSQL_URL',
  'LIBSQL_DATABASE_URL',
  'DATABASE_URL',
  'DB_URL',
  'VITE_TURSO_DATABASE_URL',
  'VITE_TURSO_URL',
] as const;

const TOKEN_ENV_KEYS = [
  'TURSO_AUTH_TOKEN',
  'TURSO_TOKEN',
  'TURSO_KEY',
  'TURSO_API_KEY',
  'TURSO_DB_TOKEN',
  'TURSO_SECRET',
  'LIBSQL_AUTH_TOKEN',
  'LIBSQL_TOKEN',
  'DATABASE_AUTH_TOKEN',
  'DATABASE_TOKEN',
  'DB_AUTH_TOKEN',
  'DB_TOKEN',
  'DB_KEY',
  'VITE_TURSO_AUTH_TOKEN',
  'VITE_TURSO_TOKEN',
  'VITE_TURSO_KEY',
] as const;

function cleanEnv(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^["']+|["']+$/g, '').trim();
}

function resolveTursoConfig(): {
  url: string;
  authToken: string;
  matchedUrlKey: string | null;
  matchedTokenKey: string | null;
} {
  let url = '';
  let matchedUrlKey: string | null = null;

  for (const key of URL_ENV_KEYS) {
    const val = cleanEnv(process.env[key]);
    if (val) {
      url = val;
      matchedUrlKey = key;
      break;
    }
  }

  // Fallback: detect any custom env var whose value is explicitly a libsql:// URL
  if (!url) {
    for (const [key, rawVal] of Object.entries(process.env)) {
      const val = cleanEnv(rawVal);
      if (val.startsWith('libsql://')) {
        url = val;
        matchedUrlKey = key;
        break;
      }
    }
  }

  let authToken = '';
  let matchedTokenKey: string | null = null;

  for (const key of TOKEN_ENV_KEYS) {
    const val = cleanEnv(process.env[key]);
    if (val) {
      authToken = val;
      matchedTokenKey = key;
      break;
    }
  }

  return { url, authToken, matchedUrlKey, matchedTokenKey };
}

export function getDbMode(): 'turso' | 'local-libsql' {
  return databaseMode;
}

export function isVercelWithoutTurso(): boolean {
  const { url } = resolveTursoConfig();
  return Boolean(process.env.VERCEL && !url);
}

export function getDbDiagnostics(): {
  hasUrl: boolean;
  hasToken: boolean;
  isVercel: boolean;
} {
  const cfg = resolveTursoConfig();
  return {
    hasUrl: Boolean(cfg.url),
    hasToken: Boolean(cfg.authToken),
    isVercel: Boolean(process.env.VERCEL),
  };
}

export function getDb(): Client {
  if (client) return client;

  const { url: tursoUrl, authToken: tursoAuthToken } = resolveTursoConfig();

  if (tursoUrl) {
    databaseMode = 'turso';
    client = createClient({
      url: tursoUrl,
      authToken: tursoAuthToken || undefined,
    });
  } else {
    databaseMode = 'local-libsql';
    // Serverless runtimes (e.g. Vercel) only allow writing to os.tmpdir()
    const baseDir = process.env.VERCEL
      ? path.join(os.tmpdir(), 'fleetfuel-data')
      : path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true });
    }
    const dbFile = path.join(baseDir, 'fleetfuel.db');
    client = createClient({
      url: `file:${dbFile}`,
    });
  }

  return client;
}

export async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = getDb();

    await db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin', 'super_user', 'user')),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Migrate existing databases whose users table CHECK constraint only allowed ('admin', 'user')
    const usersSchemaRes = await db.execute(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`
    );
    const usersTableSql = String(usersSchemaRes.rows[0]?.sql ?? '');
    if (usersTableSql && !usersTableSql.includes('super_user')) {
      const tx = await db.transaction('write');
      try {
        const recheck = await tx.execute(
          `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`
        );
        const recheckSql = String(recheck.rows[0]?.sql ?? '');
        if (recheckSql && !recheckSql.includes('super_user')) {
          await tx.execute(`DROP TABLE IF EXISTS users_new`);
          await tx.execute(`DROP TABLE IF EXISTS sessions_backup`);
          await tx.execute(`
            CREATE TABLE users_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT NOT NULL UNIQUE,
              full_name TEXT NOT NULL,
              password_hash TEXT NOT NULL,
              role TEXT NOT NULL CHECK(role IN ('admin', 'super_user', 'user')),
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )
          `);
          await tx.execute(`
            INSERT INTO users_new (id, username, full_name, password_hash, role, is_active, created_at, updated_at)
            SELECT id, username, full_name, password_hash, role, is_active, created_at, updated_at FROM users
          `);
          await tx.execute(`
            CREATE TABLE sessions_backup (
              token_hash TEXT PRIMARY KEY,
              user_id INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              expires_at TEXT NOT NULL
            )
          `);
          await tx.execute(`
            INSERT INTO sessions_backup (token_hash, user_id, created_at, expires_at)
            SELECT token_hash, user_id, created_at, expires_at FROM sessions
          `);
          await tx.execute(`DROP TABLE sessions`);
          await tx.execute(`DROP TABLE users`);
          await tx.execute(`ALTER TABLE users_new RENAME TO users`);
          await tx.execute(`
            CREATE TABLE sessions (
              token_hash TEXT PRIMARY KEY,
              user_id INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
          `);
          await tx.execute(`
            INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
            SELECT token_hash, user_id, created_at, expires_at FROM sessions_backup
          `);
          await tx.execute(`DROP TABLE sessions_backup`);
        }
        await tx.commit();
      } catch (err) {
        await tx.rollback();
        throw err;
      }
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS fuel_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_no TEXT NOT NULL,
        slip_no TEXT NOT NULL,
        fill_date TEXT NOT NULL,
        start_odo REAL NOT NULL,
        end_odo REAL NOT NULL,
        total_km REAL NOT NULL,
        liter_amount_mmk REAL NOT NULL,
        total_amount_mmk REAL NOT NULL,
        total_liters REAL NOT NULL,
        petrol_shop TEXT NOT NULL,
        location TEXT NOT NULL,
        remark TEXT NOT NULL DEFAULT '',
        has_slip INTEGER NOT NULL DEFAULT 0,
        slip_filename TEXT,
        slip_mime TEXT,
        slip_data_b64 TEXT,
        entry_mode TEXT NOT NULL DEFAULT 'odometer',
        trip_logs_json TEXT NOT NULL DEFAULT '[]',
        created_by_id INTEGER,
        created_by_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        username TEXT NOT NULL,
        user_role TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        details TEXT NOT NULL,
        ip_address TEXT,
        created_at TEXT NOT NULL
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS vehicle_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_no TEXT NOT NULL UNIQUE,
        vehicle_category TEXT NOT NULL DEFAULT 'Office',
        vehicle_type TEXT NOT NULL,
        engine_power TEXT NOT NULL,
        standard_km_per_liter REAL NOT NULL,
        fuel_type TEXT NOT NULL DEFAULT '',
        remark TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    // Safe additive migrations for existing Turso / libSQL databases
    const fuelColsRes = await db.execute(`PRAGMA table_info(fuel_entries)`);
    const fuelCols = new Set(fuelColsRes.rows.map((r) => String(r.name)));
    if (!fuelCols.has('entry_mode')) {
      try {
        await db.execute(`ALTER TABLE fuel_entries ADD COLUMN entry_mode TEXT NOT NULL DEFAULT 'odometer'`);
      } catch {
        // Ignore duplicate column race across concurrent serverless starts
      }
    }
    if (!fuelCols.has('trip_logs_json')) {
      try {
        await db.execute(`ALTER TABLE fuel_entries ADD COLUMN trip_logs_json TEXT NOT NULL DEFAULT '[]'`);
      } catch {
        // Ignore duplicate column race
      }
    }

    const profileColsRes = await db.execute(`PRAGMA table_info(vehicle_profiles)`);
    const profileCols = new Set(profileColsRes.rows.map((r) => String(r.name)));
    if (!profileCols.has('vehicle_category')) {
      try {
        await db.execute(`ALTER TABLE vehicle_profiles ADD COLUMN vehicle_category TEXT NOT NULL DEFAULT 'Office'`);
      } catch {
        // Ignore duplicate column race
      }
    }

    await db.execute(`CREATE INDEX IF NOT EXISTS idx_fuel_vehicle_no ON fuel_entries(vehicle_no)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_fuel_fill_date ON fuel_entries(fill_date DESC)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_logs_created_at ON activity_logs(created_at DESC)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_vehicle_profiles_no ON vehicle_profiles(vehicle_no)`);
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}
