import "server-only";
import { eq, lte, sql } from "drizzle-orm";
import { db } from "./db";
import { rateLimits } from "@/src/db/schema";

/**
 * Fixed-window attempt limit stored in the database.
 * One row per key. When the window ends, the next attempt starts a fresh
 * window. Rows for finished windows are removed during normal use.
 * If the database cannot be read, the limit allows the attempt. This
 * keeps sign-in and messages working during a short database problem.
 */
export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * Client address, or "local" when no proxy header is present.
 * The header can be faked when the app is exposed without a proxy, so a
 * limit that matters must not rest on this value alone.
 */
export function ipFromHeaders(requestHeaders: Headers): string {
  const forwarded = requestHeaders.get("x-forwarded-for") ?? "";
  const first = forwarded.split(",")[0]?.trim() || "";
  return first || requestHeaders.get("x-real-ip") || "local";
}

export async function rateLimit(
  key: string,
  limit = 8,
  windowMs = 10 * 60 * 1000,
): Promise<LimitResult> {
  const now = new Date();
  try {
    const rows = await db
      .insert(rateLimits)
      .values({ key, count: 1, resetAt: new Date(now.getTime() + windowMs) })
      .onConflictDoUpdate({
        target: rateLimits.key,
                set: {
          count: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= ${now} THEN ${new Date(now.getTime() + windowMs)} ELSE ${rateLimits.resetAt} END`,
        },
      })
      .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt });

    const row = rows[0];
    if (!row) return { ok: true };

    if (row.resetAt <= now) {
      await db
        .update(rateLimits)
        .set({ count: 1, resetAt: new Date(now.getTime() + windowMs) })
        .where(eq(rateLimits.key, key));
      return { ok: true };
    }

    if (row.count > limit) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000)),
      };
    }
    return { ok: true };
  } catch (error) {
    console.error("[rate-limit] check failed, attempt allowed", error);
    return { ok: true };
  }
}

export async function clearRateLimit(key: string): Promise<void> {
  try {
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
  } catch (error) {
    console.error("[rate-limit] clear failed", error);
  }
}

/** Remove limit rows whose window has ended. */
export async function pruneExpiredRateLimits(): Promise<void> {
  await db.delete(rateLimits).where(lte(rateLimits.resetAt, new Date()));
}
