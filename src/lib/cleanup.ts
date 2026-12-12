import { and, eq, inArray, lt, lte } from "drizzle-orm";
import { db } from "./db";
import {
  blockedDetails,
  errorEvents,
  listingViews,
  listings,
  rateLimits,
  sessions,
  userSearches,
} from "@/src/db/schema";

/** Rows handled per statement. A big table is cleared in steps, not in one load. */
const BATCH = 5_000;
/** Safety stop, so a bug can never loop for ever. */
const MAX_BATCHES = 200;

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

  // Expired listings: pick the ids in a small batch, then update only those.
  counts.expiredListings = 0;
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const due = await db
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(lte(listings.expiresAt, now), inArray(listings.status, ["ACTIVE", "PAUSED"])),
      )
      .limit(BATCH);
    if (due.length === 0) break;
    const result = await db
      .update(listings)
      .set({ status: "EXPIRED", updatedAt: now })
      .where(inArray(listings.id, due.map((row) => row.id)))
      .returning({ id: listings.id });
    counts.expiredListings += result.length;
    if (due.length < BATCH) break;
  }

  counts.rateLimitRowsPruned = await deleteInBatches(
    () =>
      db
        .select({ key: rateLimits.key })
        .from(rateLimits)
        .where(lte(rateLimits.resetAt, now))
        .limit(BATCH),
    (keys) => db.delete(rateLimits).where(inArray(rateLimits.key, keys)).returning({ key: rateLimits.key }),
    (rows) => rows.map((row) => row.key),
  );

  counts.expiredBlockedDetails = await deleteInBatches(
    () =>
      db
        .select({ id: blockedDetails.id })
        .from(blockedDetails)
        .where(lte(blockedDetails.blockedUntil, now))
        .limit(BATCH),
    (ids) =>
      db.delete(blockedDetails).where(inArray(blockedDetails.id, ids)).returning({ id: blockedDetails.id }),
    (rows) => rows.map((row) => row.id),
  );

  counts.expiredSessions = await deleteInBatches(
    () =>
      db.select({ id: sessions.id }).from(sessions).where(lt(sessions.expiresAt, now)).limit(BATCH),
    (ids) => db.delete(sessions).where(inArray(sessions.id, ids)).returning({ id: sessions.id }),
    (rows) => rows.map((row) => row.id),
  );

  // Old buyer activity. Views and searches are the fastest growing rows.
  counts.oldListingViews = await deleteInBatches(
    () =>
      db
        .select({ id: listingViews.id })
        .from(listingViews)
        .where(lt(listingViews.viewedAt, daysAgo(180)))
        .limit(BATCH),
    (ids) =>
      db.delete(listingViews).where(inArray(listingViews.id, ids)).returning({ id: listingViews.id }),
    (rows) => rows.map((row) => row.id),
  );

  counts.oldUserSearches = await deleteInBatches(
    () =>
      db
        .select({ id: userSearches.id })
        .from(userSearches)
        .where(lt(userSearches.createdAt, daysAgo(180)))
        .limit(BATCH),
    (ids) =>
      db.delete(userSearches).where(inArray(userSearches.id, ids)).returning({ id: userSearches.id }),
    (rows) => rows.map((row) => row.id),
  );

  // Error rows are for finding a cause this month, not for keeping for ever.
  counts.oldErrorEvents = await deleteInBatches(
    () =>
      db
        .select({ id: errorEvents.id })
        .from(errorEvents)
        .where(lt(errorEvents.createdAt, daysAgo(30)))
        .limit(BATCH),
    (ids) =>
      db.delete(errorEvents).where(inArray(errorEvents.id, ids)).returning({ id: errorEvents.id }),
    (rows) => rows.map((row) => row.id),
  );

  return counts;
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/**
 * Delete rows in small batches and count them. The caller never loads a whole
 * table into memory, and a long lock is never held on a big delete.
 */
async function deleteInBatches<Row, Removed>(
  pick: () => Promise<Row[]>,
  remove: (ids: string[]) => Promise<Removed[]>,
  idOf: (rows: Row[]) => string[],
): Promise<number> {
  let total = 0;
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const rows = await pick();
    if (rows.length === 0) break;
    const removed = await remove(idOf(rows));
    total += removed.length;
    if (rows.length < BATCH) break;
  }
  return total;
}
