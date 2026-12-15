import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db } from "./db";
import {
  adminAuditLog,
  blockedDetails,
  cleanupRuns,
  errorEvents,
  listingViews,
  listings,
  notifications,
  rateLimits,
  savedSearchMatches,
  scanJobs,
  sessions,
  userSearches,
  users,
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
 * - expired sign-in sessions are removed;
 * - buyer activity (views, searches) and error rows are removed after 180
 *   and 30 days;
 * - read-or-not notifications go after 180 days, audit rows after 365 days.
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

  // The yearly Student ID check. An expired seller must send a new ID
  // before they can post again. Each seller is told once.
  counts.expiredStudentChecks = 0;
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const due = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          isNotNull(users.studentVerifiedAt),
          isNotNull(users.studentVerificationExpiresAt),
          lte(users.studentVerificationExpiresAt, now),
        ),
      )
      .limit(BATCH);
    if (due.length === 0) break;
    const ids = due.map((row) => row.id);
    const result = await db
      .update(users)
      .set({ studentVerifiedAt: null, studentVerificationExpiresAt: null, updatedAt: now })
      .where(and(inArray(users.id, ids), lte(users.studentVerificationExpiresAt, now)))
      .returning({ id: users.id });
    for (const row of result) {
      await db.insert(notifications).values({
        id: randomUUID(),
        userId: row.id,
        type: "VERIFICATION",
        title: "Student ID check has expired",
        body: "Your yearly Student ID check has ended. Send your Student ID again from your dashboard to keep selling.",
        link: "/dashboard#verification",
      });
    }
    counts.expiredStudentChecks += result.length;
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

  // Notifications and audit rows used to grow for ever.
  counts.oldNotifications = await deleteInBatches(
    () =>
      db
        .select({ id: notifications.id })
        .from(notifications)
        .where(lt(notifications.createdAt, daysAgo(180)))
        .limit(BATCH),
    (ids) =>
      db.delete(notifications).where(inArray(notifications.id, ids)).returning({ id: notifications.id }),
    (rows) => rows.map((row) => row.id),
  );

  counts.oldAdminAuditRows = await deleteInBatches(
    () =>
      db
        .select({ id: adminAuditLog.id })
        .from(adminAuditLog)
        .where(lt(adminAuditLog.createdAt, daysAgo(365)))
        .limit(BATCH),
    (ids) =>
      db.delete(adminAuditLog).where(inArray(adminAuditLog.id, ids)).returning({ id: adminAuditLog.id }),
    (rows) => rows.map((row) => row.id),
  );

  // Old saved-search match rows and finished scan jobs are not kept for ever.
  counts.oldSavedSearchMatches = 0;
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const removed = await db.execute(sql`
      delete from ${savedSearchMatches}
      where (saved_search_id, listing_id) in (
        select saved_search_id, listing_id from ${savedSearchMatches}
        where created_at < ${daysAgo(180)} limit ${BATCH}
      )
      returning listing_id
    `);
    const rows = (removed as unknown as { rows?: unknown[] }).rows;
    const count = Array.isArray(rows) ? rows.length : 0;
    counts.oldSavedSearchMatches += count;
    if (count < BATCH) break;
  }

  counts.oldScanJobs = await deleteInBatches(
    () =>
      db
        .select({ id: scanJobs.id })
        .from(scanJobs)
        .where(and(inArray(scanJobs.status, ["CLEAN", "INFECTED", "ERROR"]), lt(scanJobs.processedAt, daysAgo(30))))
        .limit(BATCH),
    (ids) => db.delete(scanJobs).where(inArray(scanJobs.id, ids)).returning({ id: scanJobs.id }),
    (rows) => rows.map((row) => row.id),
  );

  return counts;
}

/**
 * Run the cleanup and save the result, so the health route can see a job that
 * failed or stopped. The row is written before the work starts. A crash leaves
 * a row with no finish time, and no false "all good".
 */
export async function recordCleanupRun(): Promise<Record<string, number>> {
  const id = randomUUID();
  await db.insert(cleanupRuns).values({ id, startedAt: new Date() });

  try {
    const counts = await runCleanup();
    await db
      .update(cleanupRuns)
      .set({ finishedAt: new Date(), ok: true, counts })
      .where(eq(cleanupRuns.id, id));
    return counts;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(cleanupRuns)
      .set({ finishedAt: new Date(), ok: false, error: message.slice(0, 1_000) })
      .where(eq(cleanupRuns.id, id))
      .catch((saveError) => {
        console.error("[cleanup] could not save the failed run", saveError);
      });
    throw error;
  }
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
