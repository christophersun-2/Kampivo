import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { campuses, users } from "@/src/db/schema";
import {
  deleteUserAccountAction,
  toggleUserStatusAction,
  warnSellerAction,
} from "@/app/actions/admin";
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
import { statusClass, statusText } from "@/app/admin/_lib/status";
import { verificationIsCurrent } from "@/src/lib/verification";

const ROLES = ["BUYER", "SELLER", "BOTH", "ADMIN"] as const;
const STATUSES = ["ACTIVE", "SUSPENDED"] as const;

export async function UsersSection({ sp, currentUserId }: { sp: SearchParams; currentUserId: string }) {
  const q = getParam(sp, "q");
  const roleRaw = getParam(sp, "role").toUpperCase();
  const role = (ROLES as readonly string[]).includes(roleRaw) ? roleRaw : "";
  const statusRaw = getParam(sp, "status").toUpperCase();
  const status = (STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : "";
  const page = getPage(sp);

  const campusRaw = getParam(sp, "campus");
  const campusRows = await db.select({ id: campuses.id, name: campuses.name }).from(campuses).orderBy(campuses.name);
  const campus = campusRows.some((c) => c.id === campusRaw) ? campusRaw : "";
  const conditions: SQL[] = [];
  if (campus) conditions.push(eq(users.campusId, campus));
  if (role) conditions.push(eq(users.role, role as (typeof ROLES)[number]));
  if (status) conditions.push(eq(users.status, status as (typeof STATUSES)[number]));
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(ilike(users.fullName, like), ilike(users.email, like), ilike(users.phone, like));
    if (search) conditions.push(search);
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow] = await db.select({ value: count() }).from(users).where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      phone: users.phone,
      role: users.role,
      adminRole: users.adminRole,
      status: users.status,
      verifiedAt: users.studentVerifiedAt,
      verificationExpiresAt: users.studentVerificationExpiresAt,
      createdAt: users.createdAt,
      campusName: campuses.name,
    })
    .from(users)
    .leftJoin(campuses, eq(campuses.id, users.campusId))
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const filters = { q, role, status, campus };

  return (
    <>
      <AdminToolbar
        tab="users"
        q={q}
        placeholder="Search name, email, or phone"
        selects={[
          {
            name: "role",
            label: "Role",
            value: role,
            options: [
              { value: "", label: "Any role" },
              { value: "BUYER", label: "Buyer" },
              { value: "SELLER", label: "Seller" },
              { value: "BOTH", label: "Buyer and seller" },
              { value: "ADMIN", label: "Admin" },
            ],
          },
          {
            name: "campus",
            label: "University",
            value: campus,
            options: [
              { value: "", label: "Any university" },
              ...campusRows.map((c) => ({ value: c.id, label: c.name })),
            ],
          },
          {
            name: "status",
            label: "Account status",
            value: status,
            options: [
              { value: "", label: "Any status" },
              { value: "ACTIVE", label: "Active" },
              { value: "SUSPENDED", label: "Suspended" },
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={20} />}
            title={q || role || status ? "No accounts match these filters" : "No accounts yet"}
            description={
              q || role || status
                ? "Change the filters to see more accounts."
                : "Students appear here after they create an account."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Role</th>
                  <th>Student ID</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isAdminAccount = row.role === "ADMIN" || !!row.adminRole;
                  const isSelf = row.id === currentUserId;
                  const verifiedNow = verificationIsCurrent(row.verifiedAt, row.verificationExpiresAt);
                  return (
                    <tr key={row.id}>
                      <td data-label="Account">
                        <div className="cell-main">
                          <b>
                            {row.fullName}
                            {isSelf ? " (you)" : ""}
                          </b>
                          <small className="wrap-text">{row.email}</small>
                          <small className="wrap-text">
                            {row.campusName ?? "No campus"}
                            {row.phone ? ` · ${row.phone}` : ""}
                          </small>
                        </div>
                      </td>
                      <td data-label="Role">
                        {isAdminAccount
                          ? `Admin · ${row.adminRole?.replace(/_/g, " ").toLowerCase() ?? "unknown"}`
                          : row.role === "BOTH"
                            ? "Buyer and seller"
                            : row.role.toLowerCase()}
                      </td>
                      <td data-label="Student ID">
                        <span className={verifiedNow ? "badge good" : row.verifiedAt ? "badge warn" : "badge neutral"}>
                          {verifiedNow ? "Verified" : row.verifiedAt ? "Check ended" : "None"}
                        </span>
                      </td>
                      <td data-label="Status">
                        <span className={statusClass(row.status)}>{statusText(row.status)}</span>
                      </td>
                      <td data-label="Joined">
                        <small>{row.createdAt.toLocaleDateString("en-NG")}</small>
                      </td>
                      <td data-label="Action" className="actions">
                        {isAdminAccount || isSelf ? (
                          <small>{isSelf ? "This is you" : "Protected"}</small>
                        ) : (
                          <ActionForm
                            action={toggleUserStatusAction}
                            fields={{ id: row.id }}
                            label={row.status === "ACTIVE" ? "Suspend" : "Restore"}
                            variant={row.status === "ACTIVE" ? "btn" : "primary"}
                            confirm={
                              row.status === "ACTIVE"
                                ? {
                                    title: "Suspend this account?",
                                    body: `${row.fullName} (${row.email}) cannot sign in and is signed out of every device. Their listings stay, but they cannot manage them until you restore the account.`,
                                    confirmLabel: "Suspend account",
                                  }
                                : {
                                    title: "Restore this account?",
                                    body: `${row.fullName} (${row.email}) can sign in again. The action is written to the audit log.`,
                                    confirmLabel: "Restore account",
                                  }
                            }
                          />
                        )}
                        {!isAdminAccount && !isSelf && (
                          <>
                            <ActionForm action={warnSellerAction} fields={{ userId: row.id }} label="Warn" align="start">
                              <input name="reason" placeholder="Warning reason (10+ characters)" required minLength={10} maxLength={500} aria-label={`Warning reason for ${row.fullName}`} style={{ minWidth: 200 }} />
                              <input name="note" placeholder="Optional note" maxLength={500} aria-label="Optional note" />
                            </ActionForm>
                            <ActionForm
                              action={deleteUserAccountAction}
                              fields={{ id: row.id }}
                              label="Delete"
                              align="start"
                              confirm={{
                                title: "Delete this account?",
                                body: `${row.fullName} (${row.email}), their listings, photos, chats and Student ID are removed at once. The email, phone and Student ID stay blocked for 30 days. This cannot be undone.`,
                                confirmLabel: "Delete account",
                              }}
                            >
                              <input
                                name="reason"
                                placeholder="Reason (10+ characters, goes to the audit log)"
                                required
                                minLength={10}
                                maxLength={500}
                                aria-label={`Deletion reason for ${row.fullName}`}
                                style={{ minWidth: 200 }}
                              />
                            </ActionForm>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="users" filters={filters} page={current} total={total} label="Users" />
    </>
  );
}
