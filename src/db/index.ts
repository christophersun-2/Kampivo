import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Pool size and timeouts come from .env so a small database is never
 * flooded with connections. On a managed host that gives you a pooled
 * connection string, keep DATABASE_POOL_MAX small (3 to 5).
 */
function intFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] || "");
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

const globalForDb = globalThis as unknown as { __kampivoPool?: Pool };

const pool =
  globalForDb.__kampivoPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: intFromEnv("DATABASE_POOL_MAX", 5),
    idleTimeoutMillis: intFromEnv("DATABASE_IDLE_TIMEOUT_MS", 30_000),
    connectionTimeoutMillis: intFromEnv("DATABASE_CONNECT_TIMEOUT_MS", 10_000),
    // A slow query is stopped by the database, not left running.
    statement_timeout: intFromEnv("DATABASE_STATEMENT_TIMEOUT_MS", 15_000),
    application_name: "kampivo",
  });

if (process.env.NODE_ENV !== "production") globalForDb.__kampivoPool = pool;

export const db = drizzle(pool, { schema });

// Exported so short scripts (seed, cleanup) can close the pool and exit.
export { pool };
