import { newId } from "./crypto";
import { alertAdmins } from "./alerts";
import { envProblemLines } from "./env-check";

/**
 * Diagnostic system. It answers one question: why did this fail?
 *
 * Every caught error is turned into a short record: where it happened, the
 * error name, message, code (a Postgres code, for example), the stack and a
 * small context object. The record is printed to the server log as one JSON
 * line and saved in the error_events table. An admin reads the table at
 * /admin?tab=diagnostics.
 *
 * The save never throws. If the database is the problem, the log line still
 * goes out, so a database failure cannot hide itself.
 */

export type ErrorSource = "request" | "action" | "client" | "job" | "startup";

export type ErrorFacts = {
  name: string;
  message: string;
  code?: string;
  cause?: string;
  stack?: string;
};

export type ErrorInput = {
  source: ErrorSource;
  route?: string;
  method?: string;
  userId?: string;
  digest?: string;
  meta?: Record<string, unknown>;
};

/** Keys whose value must never reach the log. */
const SECRET_KEY = /pass|secret|token|cookie|authoriz|session|api[-_]?key/i;

const MAX_MESSAGE = 1_000;
const MAX_STACK = 4_000;

/** Copy a value for the log, with secrets hidden and the size limited. */
function cleanValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return "…";
  if (value === null || value === undefined) return value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => cleanValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      out[key] = SECRET_KEY.test(key) ? "[hidden]" : cleanValue(item, depth + 1);
    }
    return out;
  }
  return String(value);
}

/** Read the useful facts out of anything that was thrown. */
export function describeError(error: unknown): ErrorFacts {
  if (error instanceof Error) {
    const extra = error as Error & { code?: unknown; digest?: unknown; cause?: unknown };
    const cause =
      extra.cause instanceof Error
        ? `${extra.cause.name}: ${extra.cause.message}`
        : typeof extra.cause === "string"
          ? extra.cause
          : undefined;
    return {
      name: error.name || "Error",
      message: (error.message || "(no message)").slice(0, MAX_MESSAGE),
      code: typeof extra.code === "string" ? extra.code.slice(0, 60) : undefined,
      cause: cause?.slice(0, MAX_MESSAGE),
      stack: error.stack?.slice(0, MAX_STACK),
    };
  }
  return {
    name: "NonError",
    message: String(error ?? "(nothing thrown)").slice(0, MAX_MESSAGE),
  };
}

/** A plain reason for the common failure codes, shown beside the message. */
export function errorHint(code: string | null | undefined, message = ""): string {
  const text = `${code ?? ""} ${message}`;
  if (text.includes("23505") || text.includes("duplicate key")) return "A row with this value already exists.";
  if (text.includes("23503") || text.includes("foreign key")) return "A linked row is missing.";
  if (text.includes("23502") || text.includes("not-null")) return "A required value was empty.";
  if (text.includes("42P01") || text.includes("does not exist")) return "A table or column is missing. A migration may not be applied.";
  if (text.includes("42703")) return "A column is missing. A migration may not be applied.";
  if (text.includes("53300") || text.includes("too many clients")) return "The database has no free connections. Check DATABASE_POOL_MAX or the database limit.";
  if (text.includes("57014") || text.includes("statement timeout")) return "The database stopped a slow query.";
  if (text.includes("ECONNREFUSED")) return "Nothing answered at that address. The service may be down.";
  if (text.includes("ENOTFOUND") || text.includes("getaddrinfo")) return "The host name was not found. Check the address.";
  if (text.includes("ENOSPC")) return "The disk is full.";
  if (text.includes("ETIMEDOUT") || text.includes("timeout")) return "The request took too long and was stopped.";
  if (text.includes("ECONNRESET")) return "The connection closed before the answer came.";
  if (text.includes("ENOENT")) return "A file or folder is missing.";
  if (text.includes("EACCES")) return "The app is not allowed to use that file or folder.";
  return "";
}

/**
 * Record one error. Prints one JSON line, then saves the row.
 * Never throws: a failed save is printed and dropped.
 */
export async function reportError(error: unknown, input: ErrorInput): Promise<void> {
  const facts = describeError(error);
  const at = new Date().toISOString();
  const route = input.route?.slice(0, 300);
  const meta =
    input.meta && typeof input.meta === "object"
      ? (cleanValue(input.meta) as Record<string, unknown>)
      : undefined;

  // One line, so Netlify function logs and `docker logs` both stay readable.
  console.error(
    "[diagnostic]",
    JSON.stringify({
      at,
      source: input.source,
      route,
      method: input.method,
      userId: input.userId,
      digest: input.digest,
      ...facts,
      meta,
    }),
  );

  try {
    const { db } = await import("./db");
    const { errorEvents } = await import("@/src/db/schema");
    await db.insert(errorEvents).values({
      id: newId(),
      source: input.source,
      name: facts.name,
      message: facts.message,
      code: facts.code ?? null,
      route: route ?? null,
      method: input.method?.slice(0, 20) ?? null,
      userId: input.userId ?? null,
      digest: input.digest?.slice(0, 100) ?? null,
      stack: [facts.cause ? `Cause: ${facts.cause}` : null, facts.stack].filter(Boolean).join("\n").slice(0, MAX_STACK) || null,
      meta: meta ?? null,
      createdAt: new Date(at),
    });
  } catch (saveError) {
    console.error(
      "[diagnostic] the error could not be saved:",
      saveError instanceof Error ? saveError.message : String(saveError),
    );
  }

  // Tell the admins. Students and buyers never get this mail, and the same
  // route alerts at most once an hour, so a failing page cannot flood a inbox.
  // A browser error uses one key for every page, because the sender is not
  // signed in and could otherwise pick many page names to make many mails.
  const alertKey =
    input.source === "client" ? "error:client" : `error:${input.source}:${route ?? "none"}`;
  await alertAdmins({
    key: alertKey,
    subject: `${facts.name} in ${route ?? input.source}`,
    text: [
      `Where: ${route ?? "(no route)"}${input.method ? ` (${input.method})` : ""}`,
      `Source: ${input.source}`,
      `Error: ${facts.name}`,
      `Message: ${facts.message}`,
      facts.code ? `Code: ${facts.code}` : "",
      input.userId ? `User id: ${input.userId}` : "",
      input.digest ? `Digest: ${input.digest}` : "",
      `When: ${at}`,
      "",
      "Open Admin > Errors for the stack and the context.",
    ]
      .filter(Boolean)
      .join("\n"),
  });
}

/** Called by instrumentation.ts for every uncaught server error. */
export async function reportRequestError(
  error: unknown,
  request: { path?: string; method?: string },
  context: { routePath?: string; routerKind?: string; routeType?: string; renderSource?: string },
): Promise<void> {
  const digest = (error as { digest?: unknown } | null)?.digest;
  await reportError(error, {
    source: "request",
    route: context.routePath,
    method: request.method,
    digest: typeof digest === "string" ? digest : undefined,
    meta: {
      path: request.path,
      routerKind: context.routerKind,
      routeType: context.routeType,
      renderSource: context.renderSource,
    },
  });
}

/**
 * Print the setup at server start, so a missing variable is named instead of
 * guessed. Runs once per process and never prints a secret value.
 */
export function logStartup(): void {
  const marker = globalThis as unknown as { __kampivoStartupLogged?: boolean };
  if (marker.__kampivoStartupLogged) return;
  marker.__kampivoStartupLogged = true;

  const missing = ["DATABASE_URL", "AUTH_SECRET"].filter((name) => !process.env[name]);
  const problems = envProblemLines();
  const facts = {
    node: process.version,
    env: process.env.NODE_ENV,
    database: process.env.DATABASE_URL ? "set" : "MISSING",
    authSecret: process.env.AUTH_SECRET ? "set" : "MISSING",
    poolMax: process.env.DATABASE_POOL_MAX || "default",
    storageDir: process.env.STORAGE_DIR || ".storage",
    clamav: process.env.CLAMAV_HOST ? "set" : "off",
    imageCheck: process.env.IMAGE_MODERATION_URL ? "on" : "off",
    mail: process.env.RESEND_API_KEY && process.env.MAIL_FROM ? "set" : "off",
    missing,
    problems,
  };
  if (missing.length || problems.length) {
    console.error("[diagnostic] start", JSON.stringify(facts));
  } else {
    console.info("[diagnostic] start", JSON.stringify(facts));
  }

  // One mail per boot when a setting is missing. Never prints the value.
  if (problems.length) {
    void alertAdmins({
      key: "startup:env",
      subject: "Server start: check the settings",
      text: ["The server started with these setting problems:", "", ...problems.map((line) => `- ${line}`), "", "Open the deployment settings and fix the names above."].join("\n"),
      windowMs: 6 * 60 * 60 * 1000,
    });
  }
}
