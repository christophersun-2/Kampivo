import { checkCleanup, checkDatabase, checkScanQueue, checkScanner, checkStorage } from "@/src/lib/health";

/**
 * Health check for the uptime monitor and the load balancer.
 * 200 = the app can serve pages. 503 = the database is down, or the daily
 * cleanup job is late, so an alert must fire.
 *
 * A public caller learns only "ok" or "error". The per-part detail needs the
 * HEALTHCHECK_TOKEN value, so the public page does not tell an attacker which
 * part is weak or down.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const [database, storage, scanner, cleanup, scanQueue] = await Promise.all([
    checkDatabase(),
    checkStorage(),
    checkScanner(),
    checkCleanup(),
    checkScanQueue(),
  ]);

  // Files in a broken bucket break every photo and avatar, so it counts too.
  const ok =
    database === "ok" && cleanup !== "error" && storage !== "error" && scanQueue !== "error";

  const token = (process.env.HEALTHCHECK_TOKEN || "").trim();
  const detailed = token.length > 0 && request.headers.get("authorization") === `Bearer ${token}`;

  const body = detailed
    ? {
        status: ok ? "ok" : "error",
        checks: { database, storage, scanner, cleanup, scanQueue },
        time: new Date().toISOString(),
      }
    : { status: ok ? "ok" : "error" };

  return Response.json(body, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
