import "../src/db/load-env";
import { recordCleanupRun } from "../src/lib/cleanup";
import { pool } from "../src/db/index";

/**
 * Daily upkeep. Run once a day, for example:
 *   npm run cleanup
 * or as a scheduled job on the server (cron / systemd timer) of:
 *   npx tsx scripts/cleanup.ts
 * It expires old listings and removes finished limit, block and
 * session rows. It never touches live accounts or live listings.
 * Each run is saved in `cleanup_runs`, so the health route can tell
 * when the job stops or fails.
 */
async function main(): Promise<void> {
  const counts = await recordCleanupRun();
  console.log("[cleanup] done:", JSON.stringify(counts));
  await pool.end();
}

main().catch((error) => {
  console.error("[cleanup] failed", error);
  process.exit(1);
});
