/**
 * Next.js calls this file on the server. It is the one place that sees an
 * error no page or action caught, so every crash gets a reason and a row in
 * the error_events table instead of a blank screen.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Do not log during `next build`; only at server start.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { logStartup } = await import("./src/lib/diagnostics");
  logStartup();
}

export async function onRequestError(
  error: unknown,
  request: { path?: string; method?: string },
  context: {
    routePath?: string;
    routerKind?: string;
    routeType?: string;
    renderSource?: string;
  },
) {
  const { reportRequestError } = await import("./src/lib/diagnostics");
  await reportRequestError(error, request, context);
}
