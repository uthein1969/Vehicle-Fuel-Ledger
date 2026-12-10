import { createClient, type Client } from '@libsql/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let client: Client | null = null;
let databaseMode: 'turso' | 'local-libsql' = 'local-libsql';
let initPromise: Promise<void> | null = null;

export function getDbMode(): 'turso' | 'local-libsql' {
  return databaseMode;
}

export function getDb(): Client {
  if (client) return client;

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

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
        role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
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

    await db.execute(`CREATE INDEX IF NOT EXISTS idx_fuel_vehicle_no ON fuel_entries(vehicle_no)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_fuel_fill_date ON fuel_entries(fill_date DESC)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_logs_created_at ON activity_logs(created_at DESC)`);
    await db.execute(`CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`);
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}
