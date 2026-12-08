import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

// One connection pool per server process. In development, Next.js reloads
// modules on every change, so the pool is kept on globalThis to avoid opening
// a new pool (and leaking connections) on each reload. In production it is
// also created once per process.
const globalForDb = globalThis as unknown as { __crmPool?: Pool };

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // Every connection uses the business time zone, so "today", ::date casts and
  // monthly reports match the office clock instead of the server's UTC clock.
  const tz = process.env.APP_TIMEZONE ?? "Asia/Riyadh";
  if (!/^[A-Za-z0-9_+\-/]+$/.test(tz)) throw new Error("APP_TIMEZONE is not valid");
  const pool = new Pool({
    connectionString,
    options: `-c timezone=${tz}`,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  pool.on("error", (err) => console.error("[db] idle client error", err.message));
  return pool;
}

// Created on first use (not at import), so builds work without a database.
function getPool(): Pool {
  if (!globalForDb.__crmPool) globalForDb.__crmPool = createPool();
  return globalForDb.__crmPool;
}

// Set DB_DEBUG=true to log every query and its time (useful to spot slow or duplicate calls).
const DEBUG = process.env.DB_DEBUG === "true";

// All queries use $1, $2 parameters. Never build SQL from user input.
export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const start = DEBUG ? performance.now() : 0;
  const res = await getPool().query<T>(text, params);
  if (DEBUG) console.log(`[sql] ${(performance.now() - start).toFixed(1)}ms ${text.replace(/\s+/g, " ").slice(0, 90)}`);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

// Runs fn inside a transaction. The client is always released, even on error,
// so connections cannot leak.
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
