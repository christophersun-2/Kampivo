import { and, count, desc, eq, gte, ilike, lte, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { adminAuditLog, users } from "@/src/db/schema";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { ClockIcon } from "@/components/icons";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";

function metaText(meta: unknown): string {
  if (!meta || typeof meta !== "object") return "";
  const record = meta as Record<string, unknown>;
  if ("previous" in record || "current" in record) {
    const previous = record.previous as Record<string, unknown> | null;
    const current = record.current as Record<string, unknown> | null;
    const roleText = [previous?.role, current?.role].filter(Boolean).map(String).join(" → ");
    const nameText = String(current?.fullName ?? previous?.fullName ?? "");
    const emailText = String(current?.email ?? previous?.email ?? "");
    const phoneText = String(current?.phone ?? previous?.phone ?? "");
    const parts = [nameText, emailText, phoneText].filter(Boolean);
    if (roleText) parts.unshift(`Account type: ${roleText}`);
    return parts.join(" · ");
  }
  return Object.entries(record)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");
}

export async function AuditSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const actorId = getParam(sp, "actor");
  const from = getParam(sp, "from");
  const to = getParam(sp, "to");
  const page = getPage(sp);

  const fromDate = from ? new Date(`${from}T00:00:00`) : null;
  const toDate = to ? new Date(`${to}T23:59:59`) : null;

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
  if (fromDate && !Number.isNaN(fromDate.getTime())) conditions.push(gte(adminAuditLog.createdAt, fromDate));
  if (toDate && !Number.isNaN(toDate.getTime())) conditions.push(lte(adminAuditLog.createdAt, toDate));
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow] = await db.select({ value: count() }).from(adminAuditLog).where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const [rows, admins] = await Promise.all([
    db
      .select({
        id: adminAuditLog.id,
        action: adminAuditLog.action,
        targetType: adminAuditLog.targetType,
        targetId: adminAuditLog.targetId,
        meta: adminAuditLog.meta,
        createdAt: adminAuditLog.createdAt,
        actor: users.fullName,
      })
      .from(adminAuditLog)
      .leftJoin(users, eq(users.id, adminAuditLog.actorId))
      .where(where)
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(PAGE_SIZE)
      .offset((current - 1) * PAGE_SIZE),
    db
      .select({ id: users.id, name: users.fullName })
      .from(users)
      .where(eq(users.role, "ADMIN"))
      .orderBy(desc(users.createdAt)),
  ]);

  const filters = { q, actor: actorId, from, to };

  const exportParams = new URLSearchParams();
  if (q) exportParams.set("q", q);
  if (actorId) exportParams.set("actor", actorId);
  if (from) exportParams.set("from", from);
  if (to) exportParams.set("to", to);
  const exportHref = `/admin/audit/export?${exportParams.toString()}`;

  return (
    <>
      <div className="admin-note">
        <ClockIcon />
        <span>
          Every administrative change is written here with the admin, the target and the details. This log
          cannot be edited or deleted from the panel.
        </span>
      </div>

      <AdminToolbar
        tab="audit"
        q={q}
        placeholder="Search action, type, or target ID"
        selects={[
          {
            name: "actor",
            label: "Admin",
            value: actorId,
            options: [{ value: "", label: "Any admin" }, ...admins.map((a) => ({ value: a.id, label: a.name }))],
          },
        ]}
      />

      <form className="admin-datebar" method="get" action="/admin">
        <input type="hidden" name="tab" value="audit" />
        {q && <input type="hidden" name="q" value={q} />}
        {actorId && <input type="hidden" name="actor" value={actorId} />}
        <label className="admin-select">
          <span>From</span>
          <input className="input" type="date" name="from" defaultValue={from} />
        </label>
        <label className="admin-select">
          <span>To</span>
          <input className="input" type="date" name="to" defaultValue={to} />
        </label>
        <button className="btn small" type="submit">
          Apply dates
        </button>
        <a className="btn small" href={exportHref}>
          Download CSV
        </a>
      </form>

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<ClockIcon size={20} />}
            title={q || actorId || from || to ? "No activity matches these filters" : "No admin activity yet"}
            description="Decisions, removals and account changes appear here."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Admin</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Action">
                      <b>{row.action}</b>
                    </td>
                    <td data-label="Admin">{row.actor ?? "System"}</td>
                    <td data-label="Target">
                      <div className="cell-main">
                        <span>{row.targetType?.replace(/_/g, " ") ?? "—"}</span>
                        {row.targetId && <small className="wrap-text">{row.targetId}</small>}
                      </div>
                    </td>
                    <td data-label="Details">
                      <small className="wrap-text">{metaText(row.meta) || "—"}</small>
                    </td>
                    <td data-label="When">
                      <small>{row.createdAt.toLocaleString("en-NG")}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="audit" filters={filters} page={current} total={total} label="Audit log" />
    </>
  );
}
