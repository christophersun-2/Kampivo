import { connect } from "node:net";
import { stat } from "node:fs/promises";

/** One health check result. "skipped" means the part is not set up yet. */
export type Check = "ok" | "error" | "skipped";

/** A daily job that did not finish in 26 hours is late, not only slow. */
const CLEANUP_MAX_AGE_MS = 26 * 60 * 60 * 1000;

export async function checkDatabase(): Promise<Check> {
  try {
    const { db } = await import("./db");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`select 1`);
    return "ok";
  } catch (error) {
    console.error("[health] database check failed", error);
    return "error";
  }
}

/**
 * The bucket must answer. With the local driver, the folder must exist and be
 * writable.
 */
export async function checkStorage(): Promise<Check> {
  if (process.env.STORAGE_DRIVER?.trim().toLowerCase() === "s3") {
    try {
      const storage = await import("./storage");
      const missing = storage.missingStorageSettings();
      if (missing.length > 0) {
        console.error("[health] storage settings are empty:", missing.join(", "));
        return "error";
      }
      const { HeadBucketCommand, S3Client } = await import("@aws-sdk/client-s3");
      const account = (process.env.R2_ACCOUNT_ID || "").trim();
      const client = new S3Client({
        region: "auto",
        endpoint: (process.env.R2_ENDPOINT || "").trim() || `https://${account}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: (process.env.R2_ACCESS_KEY_ID || "").trim(),
          secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || "").trim(),
        },
      });
      await client.send(
        new HeadBucketCommand({ Bucket: (process.env.R2_BUCKET || "").trim() }),
      );
      return "ok";
    } catch (error) {
      console.error("[health] bucket check failed", error);
      return "error";
    }
  }
  try {
    const { writeFile, unlink, mkdir } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const root = join(process.cwd(), process.env.STORAGE_DIR || ".storage");
    await mkdir(root, { recursive: true });
    const probe = join(root, `.health-${Date.now()}`);
    await writeFile(probe, "ok");
    await unlink(probe);
    const info = await stat(root);
    return info.isDirectory() ? "ok" : "error";
  } catch (error) {
    console.error("[health] storage check failed", error);
    return "error";
  }
}

/** A short TCP connect to the virus scanner. Not set means the scan is off. */
export async function checkScanner(): Promise<Check> {
  const host = (process.env.CLAMAV_HOST || "").trim();
  if (!host) return "skipped";
  const port = Number(process.env.CLAMAV_PORT || "3310") || 3310;
  return new Promise<Check>((resolve) => {
    const socket = connect({ host, port });
    const done = (result: Check) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(3_000, () => done("error"));
    socket.on("connect", () => done("ok"));
    socket.on("error", () => done("error"));
  });
}

/**
 * Async scan queue: a job that waits more than 30 minutes means the worker
 * stopped. No scan jobs at all means async scanning has not been used yet.
 */
export async function checkScanQueue(): Promise<Check> {
  try {
    const { db } = await import("./db");
    const { and, eq, lt, or } = await import("drizzle-orm");
    const { scanJobs } = await import("@/src/db/schema");
    const stuck = await db
      .select({ id: scanJobs.id })
      .from(scanJobs)
      .where(
        and(
          or(eq(scanJobs.status, "PENDING"), eq(scanJobs.status, "PROCESSING")),
          lt(scanJobs.updatedAt, new Date(Date.now() - 30 * 60 * 1000)),
        ),
      )
      .limit(1);
    if (stuck.length > 0) return "error";
    const any = await db.select({ id: scanJobs.id }).from(scanJobs).limit(1);
    return any.length > 0 ? "ok" : "skipped";
  } catch (error) {
    console.error("[health] scan queue check failed", error);
    return "error";
  }
}

/**
 * The last good cleanup run must be less than 26 hours old.
 * No run yet means the job is not set up here, so it is "skipped".
 */
export async function checkCleanup(): Promise<Check> {
  try {
    const { db } = await import("./db");
    const { desc, eq } = await import("drizzle-orm");
    const { cleanupRuns } = await import("@/src/db/schema");
    const rows = await db
      .select({ finishedAt: cleanupRuns.finishedAt })
      .from(cleanupRuns)
      .where(eq(cleanupRuns.ok, true))
      .orderBy(desc(cleanupRuns.finishedAt))
      .limit(1);
    const last = rows[0]?.finishedAt;
    if (!last) return "skipped";
    const age = Date.now() - new Date(last).getTime();
    return age < CLEANUP_MAX_AGE_MS ? "ok" : "error";
  } catch (error) {
    console.error("[health] cleanup check failed", error);
    return "error";
  }
}
