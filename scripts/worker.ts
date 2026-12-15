import "../src/db/load-env";
import { recordCleanupRun } from "../src/lib/cleanup";
import { processNextScanJob, recoverStuckScanJobs } from "../src/lib/scan-queue";
import { pool } from "../src/db/index";

/**
 * Background worker. Runs two jobs in one process:
 *   1. The async virus scan queue (UPLOAD_SCAN_MODE=async).
 *   2. The daily cleanup, at start and then every 24 hours.
 *
 * Run: npm run worker
 * In Docker Compose it is the "worker" service. Use one worker per database;
 * more workers are safe because scan jobs are claimed with SKIP LOCKED.
 */
const CLEANUP_EVERY_MS = 24 * 60 * 60 * 1000;
const IDLE_SLEEP_MS = Math.max(1_000, Number(process.env.SCAN_WORKER_INTERVAL_MS || 5_000) || 5_000);

let stopping = false;
let lastCleanup = 0;
let lastRecovery = 0;
const RECOVERY_EVERY_MS = 5 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cleanupIfDue(): Promise<void> {
  if (lastCleanup !== 0 && Date.now() - lastCleanup < CLEANUP_EVERY_MS) return;
  lastCleanup = Date.now();
  try {
    const counts = await recordCleanupRun();
    console.log("[worker] cleanup done", JSON.stringify(counts));
  } catch (error) {
    console.error("[worker] cleanup failed", error);
  }
}

async function recoverIfDue(): Promise<void> {
  if (lastRecovery !== 0 && Date.now() - lastRecovery < RECOVERY_EVERY_MS) return;
  lastRecovery = Date.now();
  try {
    await recoverStuckScanJobs();
  } catch (error) {
    console.error("[worker] stuck-job recovery failed", error);
  }
}

async function drainScans(): Promise<boolean> {
  for (let round = 0; round < 20 && !stopping; round += 1) {
    const result = await processNextScanJob().catch((error) => {
      console.error("[worker] scan loop error", error);
      return "retry" as const;
    });
    if (result === "empty") return round > 0;
    if (result === "retry") return true;
  }
  return false;
}

async function main(): Promise<void> {
  console.log("[worker] started");
  while (!stopping) {
    await cleanupIfDue();
    await recoverIfDue();
    const worked = await drainScans();
    if (!worked) await sleep(IDLE_SLEEP_MS);
  }
  await pool.end();
  console.log("[worker] stopped");
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

main().catch((error) => {
  console.error("[worker] failed", error);
  process.exit(1);
});
