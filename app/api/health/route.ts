import { checkCleanup, checkDatabase, checkScanner, checkStorage } from "@/src/lib/health";

/**
 * Health check for the uptime monitor and the load balancer.
 * 200 = the app can serve pages. 503 = the database is down, or the daily
 * cleanup job is late, so an alert must fire.
 * The page never names a secret or a connection string.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const [database, storage, scanner, cleanup] = await Promise.all([
    checkDatabase(),
    checkStorage(),
    checkScanner(),
    checkCleanup(),
  ]);

  // Files in a broken bucket break every photo and avatar, so it counts too.
  const ok = database === "ok" && cleanup !== "error" && storage !== "error";
  return Response.json(
    {
      status: ok ? "ok" : "error",
      checks: { database, storage, scanner, cleanup },
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
