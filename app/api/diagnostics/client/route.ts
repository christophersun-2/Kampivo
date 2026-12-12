import { reportError } from "@/src/lib/diagnostics";
import { rateLimit } from "@/src/lib/rate-limit";

/**
 * A browser sends its error here from app/error.tsx. The route is public, so
 * it is limited per IP and stores only text, never a cookie or a header.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      message?: unknown;
      digest?: unknown;
      stack?: unknown;
      path?: unknown;
    };
    const message = String(body.message ?? "").slice(0, 500);
    if (!message) return new Response(null, { status: 204 });

    const ip =
      (request.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const allowed = await rateLimit(`diagnostics:${ip}`, 20, 60 * 60 * 1000);
    if (!allowed.ok) return new Response(null, { status: 204 });

    await reportError(new Error(message), {
      source: "client",
      route: String(body.path ?? "").slice(0, 300),
      digest: String(body.digest ?? "").slice(0, 100) || undefined,
      meta: { stack: String(body.stack ?? "").slice(0, 3_000) || undefined },
    });
  } catch (error) {
    await reportError(error, { source: "action", route: "/api/diagnostics/client" });
  }
  return new Response(null, { status: 204 });
}
