/**
 * Next.js calls this file on the server. It is the one place that sees an
 * error no page or action caught, so every crash gets a reason and a row in
 * the error_events table instead of a blank screen.
 *
 * This file is built twice: once for the node runtime and once for the edge
 * runtime. The imports sit inside a positive `=== "nodejs"` block, so the edge
 * build drops them. Do not turn this into an early `return`: the edge build
 * would then keep the database driver and fail on `node:fs` and `node:crypto`.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Do not log during `next build`; only at server start.
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      const { logStartup } = await import("./src/lib/diagnostics");
      logStartup();
    }
  }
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
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportRequestError } = await import("./src/lib/diagnostics");
    await reportRequestError(error, request, context);
  }
}
