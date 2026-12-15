import { NextResponse } from "next/server";
import { and, asc, eq, gte, ilike, lte, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { adminAuditLog, users } from "@/src/db/schema";
import { adminCan, getCurrentUser, twoFactorReady } from "@/src/lib/auth";
import { escapeLike } from "@/src/lib/format";

/** A cell that a spreadsheet opens as text and cannot run. */
function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function date(name: string): Date | null {
  if (!name) return null;
  const value = new Date(`${name}T00:00:00`);
  return Number.isNaN(value.getTime()) ? null : value;
}

/**
 * Download the audit log as CSV, with the same filters as the page.
 * Only a role that may read the audit log can download it.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  // The admin pages close until two-step sign-in is on. A download must close too.
  if (!adminCan(user, "audit") || !twoFactorReady(user)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim();
  const actorId = (url.searchParams.get("actor") || "").trim();
  const from = date((url.searchParams.get("from") || "").trim());
  const toRaw = (url.searchParams.get("to") || "").trim();
  const to = toRaw ? new Date(`${toRaw}T23:59:59`) : null;

  const conditions: SQL[] = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(
      ilike(adminAuditLog.action, like),
      ilike(adminAuditLog.targetType, like),
      ilike(adminAuditLog.targetId, like),
    );
    if (search) conditions.push(search);
  }
  if (actorId) conditions.push(eq(adminAuditLog.actorId, actorId));
  if (from) conditions.push(gte(adminAuditLog.createdAt, from));
  if (to && !Number.isNaN(to.getTime())) conditions.push(lte(adminAuditLog.createdAt, to));

  const rows = await db
    .select({
      createdAt: adminAuditLog.createdAt,
      action: adminAuditLog.action,
      actor: users.fullName,
      actorEmail: users.email,
      targetType: adminAuditLog.targetType,
      targetId: adminAuditLog.targetId,
      meta: adminAuditLog.meta,
    })
    .from(adminAuditLog)
    .leftJoin(users, eq(users.id, adminAuditLog.actorId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(adminAuditLog.createdAt))
    .limit(5000);

  const header = ["When", "Action", "Admin", "Admin email", "Target type", "Target id", "Details"];
  const lines = [header.map(cell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        cell(row.createdAt.toISOString()),
        cell(row.action),
        cell(row.actor ?? "System"),
        cell(row.actorEmail ?? ""),
        cell(row.targetType ?? ""),
        cell(row.targetId ?? ""),
        cell(row.meta ? JSON.stringify(row.meta) : ""),
      ].join(","),
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="kampivo-audit-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
