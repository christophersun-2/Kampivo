import { asc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { users } from "@/src/db/schema";
import { createAdminAction, setAdminRoleAction, toggleAdminStatusAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { EmptyState, Panel } from "@/components/ui";
import { KeyIcon } from "@/components/icons";
import { statusClass, statusText } from "@/app/admin/_lib/status";

const ROLE_OPTIONS = [
  { value: "SUPER_ADMIN", label: "Super admin" },
  { value: "MODERATOR", label: "Moderator" },
  { value: "DISPUTE_OFFICER", label: "Dispute officer" },
  { value: "FINANCE_ADMIN", label: "Finance admin" },
  { value: "SUPPORT", label: "Support" },
] as const;

function roleLabel(role: string | null): string {
  return role ? role.replace(/_/g, " ").toLowerCase() : "—";
}

export async function AdminsSection({ currentUserId }: { currentUserId: string }) {
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      adminRole: users.adminRole,
      status: users.status,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.role, "ADMIN"))
    .orderBy(asc(users.fullName));

  return (
    <>
      <Panel title="Create admin account" description="The new admin signs in with the email and password you set. Share the password securely.">
        <ActionForm action={createAdminAction} label="Create admin" variant="primary" size="normal" align="start">
          <div className="form-grid">
            <label className="field">
              <span>Full name</span>
              <input name="fullName" required minLength={2} maxLength={120} autoComplete="off" placeholder="Adaeze Okafor" />
            </label>
            <label className="field">
              <span>Email</span>
              <input name="email" type="email" required maxLength={254} autoComplete="off" placeholder="name@kampivo.test" />
            </label>
            <label className="field">
              <span>Password (min 10 characters)</span>
              <input name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" />
            </label>
            <label className="field">
              <span>Role</span>
              <select name="adminRole" defaultValue="MODERATOR">
                {ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>
        </ActionForm>
      </Panel>

      <div className="table-card" style={{ marginTop: 20 }}>
        {rows.length === 0 ? (
          <EmptyState icon={<KeyIcon size={20} />} title="No admin accounts" description="Create the first admin account above." />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Admin</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th className="actions">Change role</th>
                  <th className="actions">Account</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isSelf = row.id === currentUserId;
                  return (
                    <tr key={row.id}>
                      <td data-label="Admin">
                        <div className="cell-main">
                          <span>
                            {row.fullName}
                            {isSelf ? " (you)" : ""}
                          </span>
                          <small className="wrap-text">{row.email}</small>
                        </div>
                      </td>
                      <td data-label="Role">{roleLabel(row.adminRole)}</td>
                      <td data-label="Status">
                        <span className={statusClass(row.status === "ACTIVE" ? "ACTIVE" : "SUSPENDED")}>
                          {row.status === "ACTIVE" ? statusText("ACTIVE") : "Disabled"}
                        </span>
                      </td>
                      <td data-label="Created">{row.createdAt.toLocaleDateString("en-NG")}</td>
                      <td data-label="Change role" className="actions">
                        <ActionForm action={setAdminRoleAction} fields={{ id: row.id }} label="Save role" align="start">
                          <select name="adminRole" defaultValue={row.adminRole ?? "MODERATOR"} aria-label={`Role for ${row.fullName}`}>
                            {ROLE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                        </ActionForm>
                      </td>
                      <td data-label="Account" className="actions">
                        {isSelf ? (
                          <small>Your account</small>
                        ) : (
                          <ActionForm
                            action={toggleAdminStatusAction}
                            fields={{ id: row.id }}
                            label={row.status === "ACTIVE" ? "Disable" : "Enable"}
                            confirm={
                              row.status === "ACTIVE"
                                ? {
                                    title: "Disable this admin?",
                                    body: `${row.fullName} (${row.email}) is signed out of every device and cannot sign in until you enable the account again.`,
                                    confirmLabel: "Disable admin",
                                  }
                                : undefined
                            }
                          />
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
    </>
  );
}
