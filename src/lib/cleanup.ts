import { and, inArray, lt, lte } from "drizzle-orm";
import { db } from "./db";
import { blockedDetails, listings, rateLimits, sessions } from "@/src/db/schema";

/**
 * Daily upkeep that used to need manual work:
 * - listings whose time has passed become EXPIRED;
 * - finished attempt-limit rows are removed;
 * - finished 30-day block rows are removed;
 * - expired sign-in sessions are removed.
 * Each step is counted so the caller can log what happened.
 */
export async function runCleanup(): Promise<Record<string, number>> {
  const now = new Date();
  const counts: Record<string, number> = {};

  const expiredListings = await db
    .update(listings)
    .set({ status: "EXPIRED", updatedAt: now })
    .where(
      and(
        lte(listings.expiresAt, now),
        inArray(listings.status, ["ACTIVE", "PAUSED"]),
      ),
    )
    .returning({ id: listings.id });
  counts.expiredListings = expiredListings.length;

  const removedLimits = await db
    .delete(rateLimits)
    .where(lte(rateLimits.resetAt, now))
    .returning({ key: rateLimits.key });
  counts.rateLimitRowsPruned = removedLimits.length;

  const removedBlocks = await db
    .delete(blockedDetails)
    .where(lte(blockedDetails.blockedUntil, now))
    .returning({ id: blockedDetails.id });
  counts.expiredBlockedDetails = removedBlocks.length;

  const removedSessions = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  counts.expiredSessions = removedSessions.length;

  return counts;
}
