import "server-only";
import { and, asc, eq, inArray, lt, lte } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { notifications, scanJobs } from "@/src/db/schema";
import { newId } from "./crypto";
import { copyObject, deleteObject, readObject, asyncScanEnabled } from "./storage";
import { scanBuffer } from "./virus-scan";

/**
 * Async virus scan queue.
 *
 * With UPLOAD_SCAN_MODE=async, putObject writes the file to quarantine and
 * writes a PENDING row here. The worker (scripts/worker.ts) claims rows with
 * SKIP LOCKED, scans the file, then copies it to the public key when clean.
 * An infected file is deleted and never reaches the public key.
 */
export type ScanJob = typeof scanJobs.$inferSelect;

const MAX_ATTEMPTS = 5;
/** A failed job waits this long before another try, so a scanner restart works. */
const RETRY_DELAY_MS = 30_000;
/** A job left in PROCESSING by a stopped worker is claimed again after this. */
const STUCK_PROCESSING_MS = 15 * 60 * 1000;

/** True when one of these final keys is waiting for a scan or failed one. */
export async function scanBlockReason(keys: string[]): Promise<string | null> {
  const clean = keys.filter(Boolean);
  if (clean.length === 0) return null;
  const rows = await db
    .select({ status: scanJobs.status })
    .from(scanJobs)
    .where(inArray(scanJobs.finalKey, clean));
  if (rows.some((row) => row.status === "INFECTED" || row.status === "ERROR")) {
    return "A file for this item failed the virus check. Reject it and ask the user to upload a new file.";
  }
  if (rows.some((row) => row.status === "PENDING" || row.status === "PROCESSING")) {
    return "A file for this item is still being checked for viruses. Try again in a minute.";
  }
  return null;
}

/**
 * Put jobs left in PROCESSING by a stopped or killed worker back in the queue.
 * A crashed worker must not block an approval for ever.
 */
export async function recoverStuckScanJobs(): Promise<number> {
  const rows = await db
    .update(scanJobs)
    .set({
      status: "PENDING",
      updatedAt: new Date(),
      lastError: "The scan worker stopped before this file was checked.",
    })
    .where(
      and(
        eq(scanJobs.status, "PROCESSING"),
        lt(scanJobs.updatedAt, new Date(Date.now() - STUCK_PROCESSING_MS)),
      ),
    )
    .returning({ id: scanJobs.id });
  if (rows.length > 0) console.warn(`[scan] recovered ${rows.length} stuck job(s)`);
  return rows.length;
}

/** Claim one job and scan it. Returns "empty", "done" or "retry". */
export async function processNextScanJob(): Promise<"empty" | "done" | "retry"> {
  const claimed = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(scanJobs)
      // A failed job carries a future updatedAt, so a retry waits its turn.
      .where(and(eq(scanJobs.status, "PENDING"), lte(scanJobs.updatedAt, new Date())))
      .orderBy(asc(scanJobs.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    const job = rows[0];
    if (!job) return null;
    const updated = await tx
      .update(scanJobs)
      .set({ status: "PROCESSING", attempts: job.attempts + 1, updatedAt: new Date() })
      .where(eq(scanJobs.id, job.id))
      .returning();
    return updated[0] ?? null;
  });

  if (!claimed) return "empty";
  const job = claimed;

  try {
    const file = await readObject(job.quarantineKey);
    const verdict = await scanBuffer(file.body);

    if (verdict === "infected") {
      await deleteObject(job.quarantineKey);
      await db
        .update(scanJobs)
        .set({
          status: "INFECTED",
          lastError: "Virus found",
          updatedAt: new Date(),
          processedAt: new Date(),
        })
        .where(eq(scanJobs.id, job.id));
      await db.insert(notifications).values({
        id: newId(),
        userId: job.ownerId,
        type: "SYSTEM",
        title: "A file failed the virus check",
        body: "A file you uploaded failed the virus check and was removed. Upload a different file.",
        link: job.bucket === "student-ids" ? "/dashboard#verification" : "/dashboard",
      });
      console.error("[scan] infected file removed", job.finalKey);
      return "done";
    }

    // "clean" or "skipped" (no scanner set up): promote to the public key.
    await copyObject(job.quarantineKey, job.finalKey, job.mimeType);
    await deleteObject(job.quarantineKey);
    await db
      .update(scanJobs)
      .set({ status: "CLEAN", updatedAt: new Date(), processedAt: new Date() })
      .where(eq(scanJobs.id, job.id));
    return "done";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed = job.attempts >= MAX_ATTEMPTS;
    await db
      .update(scanJobs)
      .set({
        status: failed ? "ERROR" : "PENDING",
        lastError: message.slice(0, 500),
        updatedAt: new Date(Date.now() + (failed ? 0 : RETRY_DELAY_MS)),
        processedAt: failed ? new Date() : null,
      })
      .where(eq(scanJobs.id, job.id));
    console.error("[scan] job failed", job.finalKey, message);
    return "retry";
  }
}

/** Exposed for the health check: is async scanning turned on? */
export function scanQueueEnabled(): boolean {
  return asyncScanEnabled();
}
