import { and, count, desc, eq, gt, ilike, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { sessions, users } from "@/src/db/schema";
import { revokeSessionAction, revokeUserSessionsAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { UsersIcon } from "@/components/icons";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";

function shortAgent(value: string | null): string {
  if (!value) return "Unknown device";
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

/**
 * Every live sign-in. The list shows the device, the address and when the
 * session ends. A moderator can end one session, or all sessions of one
 * person. Each end is written to the audit log.
 */
export async function SessionsSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const page = getPage(sp);
  const now = new Date();

  const conditions: SQL[] = [gt(sessions.expiresAt, now)];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(ilike(users.fullName, like), ilike(users.email, like), ilike(sessions.ip, like));
    if (search) conditions.push(search);
  }
  const where = and(...conditions);

  const [countRow, totalRow] = await Promise.all([
    db
      .select({ value: count() })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(where),
    db.select({ value: count() }).from(sessions).where(gt(sessions.expiresAt, now)),
  ]);

  const total = countRow[0]?.value ?? 0;
  const live = totalRow[0]?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select({
      id: sessions.id,
      userId: sessions.userId,
      name: users.fullName,
      email: users.email,
      role: users.role,
      adminRole: users.adminRole,
      ip: sessions.ip,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(where)
    .orderBy(desc(sessions.createdAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  return (
    <>
      <div className="admin-note">
        <UsersIcon />
        <span>
          These are the live sign-ins right now: {live}. A student session lasts 30 days. An admin
          session lasts 12 hours. End a sign-in when a device is lost or an account looks wrong. The
          person is signed out at once.
        </span>
      </div>

      <AdminToolbar tab="sessions" q={q} placeholder="Search name, email, or address" />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={20} />}
            title={q ? "No live sign-in matches this search" : "No live sign-ins"}
            description="A session appears here as soon as a person signs in."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Device</th>
                  <th>Address</th>
                  <th>Started</th>
                  <th>Ends</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Person">
                      <div className="cell-main">
                        <b>{row.name}</b>
                        <small className="wrap-text">{row.email}</small>
                        {row.adminRole && <small>Admin · {row.adminRole.replace(/_/g, " ").toLowerCase()}</small>}
                      </div>
                    </td>
                    <td data-label="Device">
                      <small className="wrap-text">{shortAgent(row.userAgent)}</small>
                    </td>
                    <td data-label="Address">
                      <small>{row.ip ?? "—"}</small>
                    </td>
                    <td data-label="Started">
                      <small>{row.createdAt.toLocaleString("en-NG")}</small>
                    </td>
                    <td data-label="Ends">
                      <small>{row.expiresAt.toLocaleString("en-NG")}</small>
                    </td>
                    <td data-label="Action" className="actions">
                      <div className="inline" style={{ gap: 8, flexWrap: "wrap" }}>
                        <ActionForm
                          action={revokeSessionAction}
                          fields={{ id: row.id }}
                          label="End"
                          confirm={{
                            title: "End this sign-in?",
                            body: `${row.name} is signed out on this device at once. Other devices stay signed in.`,
                            confirmLabel: "End sign-in",
                          }}
                        />
                        <ActionForm
                          action={revokeUserSessionsAction}
                          fields={{ userId: row.userId }}
                          label="End all"
                          confirm={{
                            title: "End every sign-in for this person?",
                            body: `${row.name} is signed out on every device and must sign in again.`,
                            confirmLabel: "End all sign-ins",
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="sessions" filters={{ q }} page={current} total={total} label="Sign-ins" />
    </>
  );
}
