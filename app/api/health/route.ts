import { checkDatabase, checkScanner, checkStorage } from "@/src/lib/health";

/**
 * Health check for the uptime monitor and the load balancer.
 * 200 = the app can serve pages. 503 = the database is down, so it cannot.
 * The page never names a secret or a connection string.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const [database, storage, scanner] = await Promise.all([
    checkDatabase(),
    checkStorage(),
    checkScanner(),
  ]);

  const ok = database === "ok";
  return Response.json(
    {
      status: ok ? "ok" : "error",
      checks: { database, storage, scanner },
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
