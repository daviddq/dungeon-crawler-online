// PostgreSQL connection. Production: real server (`DATABASE_URL`, pg driver).
// Development and tests: PGlite (Postgres compiled to WASM, in-process), no Docker.
import { mkdirSync } from 'node:fs';
import pg from 'pg';

export interface Db {
  readonly kind: 'postgres' | 'pglite';
  /** A single statement with parameters ($1, $2…). */
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Several statements without parameters (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export function connectPostgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  pool.on('error', (err) => console.warn('[db] pool error:', err.message));
  return {
    kind: 'postgres',
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}

/** `dataDir` = data folder, or `undefined` for an in-memory database. */
export async function connectPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir);
  return {
    kind: 'pglite',
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await db.query<T>(sql, params);
      return res.rows;
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
    close: () => db.close(),
  };
}
