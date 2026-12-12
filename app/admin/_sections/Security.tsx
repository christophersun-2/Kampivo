import { asc, eq } from "drizzle-orm";
import QRCode from "qrcode";
import { db } from "@/src/lib/db";
import { users } from "@/src/db/schema";
import { isAdmin, requireAdmin, getCurrentUserSecrets } from "@/src/lib/auth";
import { twoFactorUri } from "@/src/lib/two-factor";
import {
  confirmTwoFactorAction,
  disableTwoFactorAction,
  resetAdminTwoFactorAction,
  startTwoFactorSetupAction,
} from "@/app/actions/admin-two-factor";
import { ActionForm } from "@/components/admin/ActionForm";
import { Panel } from "@/components/ui";
import { ShieldPlainIcon } from "@/components/icons";

/** Own two-step sign-in, plus the two-step state of every admin account. */
export async function SecuritySection({ currentUserId }: { currentUserId: string }) {
  const me = await requireAdmin("security");
  const canResetOthers = isAdmin(me) && me.adminRole === "SUPER_ADMIN";
  // A secret is read only on this page, which is the page that shows it.
  const mySecrets = await getCurrentUserSecrets();
  const mySecret = mySecrets?.twoFactorSecret ?? null;

  const admins = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      adminRole: users.adminRole,
      twoFactorEnabledAt: users.twoFactorEnabledAt,
    })
    .from(users)
    .where(eq(users.role, "ADMIN"))
    .orderBy(asc(users.fullName));

  const setupNeeded = !me.twoFactorEnabledAt && !!mySecret;
  const qrDataUrl = setupNeeded
    ? await QRCode.toDataURL(twoFactorUri(me.email, mySecret!), {
        margin: 1,
        width: 220,
        errorCorrectionLevel: "M",
      })
    : null;

  return (
    <>
      <div className="admin-note">
        <ShieldPlainIcon />
        <span>
          Two-step sign-in asks for a 6-digit code from an authenticator app after the password. It is
          optional, and every admin turns it on for their own account. When it is on, a stolen
          password alone cannot open the admin panel.
        </span>
      </div>

      <Panel
        title="Your two-step sign-in"
        description={
          me.twoFactorEnabledAt
            ? "It is on. Sign-in needs the password and a code from your app."
            : "It is off. Turn it on to protect this admin account."
        }
      >
        {me.twoFactorEnabledAt ? (
          <ActionForm
            action={disableTwoFactorAction}
            label="Turn off two-step sign-in"
            size="normal"
            confirm={{
              title: "Turn off two-step sign-in?",
              body: "Your account will open with a password only. Anyone with the password can then use the admin panel.",
              confirmLabel: "Turn it off",
            }}
            align="start"
          >
            <div className="form-grid" style={{ width: "100%" }}>
              <label className="field">
                <span>Your password</span>
                <input name="password" type="password" required autoComplete="current-password" />
              </label>
              <label className="field">
                <span>Current 6-digit code</span>
                <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="123456" />
              </label>
            </div>
          </ActionForm>
        ) : setupNeeded ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="inline" style={{ gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
              {qrDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrDataUrl} width={220} height={220} alt="QR code for your authenticator app" />
              )}
              <div style={{ maxWidth: 360 }}>
                <p style={{ marginTop: 0 }}>
                  Open Google Authenticator, Authy or 1Password, choose “Add account”, then scan this
                  code.
                </p>
                <p className="muted" style={{ fontSize: 12 }}>
                  Cannot scan? Type this key into the app:
                  <br />
                  <code style={{ wordBreak: "break-all" }}>{mySecret}</code>
                </p>
                <p className="muted" style={{ fontSize: 12 }}>
                  Keep this key somewhere safe. If you lose your phone, a super admin can reset
                  two-step sign-in for you.
                </p>
              </div>
            </div>
            <ActionForm action={confirmTwoFactorAction} label="Turn on two-step sign-in" variant="primary" size="normal" align="start">
              <label className="field">
                <span>6-digit code from the app</span>
                <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="123456" />
              </label>
            </ActionForm>
          </div>
        ) : (
          <ActionForm action={startTwoFactorSetupAction} label="Set up two-step sign-in" variant="primary" size="normal" align="start" />
        )}
      </Panel>

      <div className="table-card" style={{ marginTop: 20 }}>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Admin</th>
                <th>Role</th>
                <th>Two-step sign-in</th>
                {canResetOthers && <th className="actions">Reset</th>}
              </tr>
            </thead>
            <tbody>
              {admins.map((row) => (
                <tr key={row.id}>
                  <td data-label="Admin">
                    <div className="cell-main">
                      <span>
                        {row.fullName}
                        {row.id === currentUserId ? " (you)" : ""}
                      </span>
                      <small className="wrap-text">{row.email}</small>
                    </div>
                  </td>
                  <td data-label="Role">{row.adminRole ? row.adminRole.replace(/_/g, " ").toLowerCase() : "—"}</td>
                  <td data-label="Two-step sign-in">{row.twoFactorEnabledAt ? "On" : "Off"}</td>
                  {canResetOthers && (
                    <td data-label="Reset" className="actions">
                      {row.twoFactorEnabledAt && row.id !== currentUserId ? (
                        <ActionForm
                          action={resetAdminTwoFactorAction}
                          fields={{ id: row.id }}
                          label="Reset"
                          confirm={{
                            title: "Reset two-step sign-in?",
                            body: `${row.fullName} will sign in with a password only, until they set up two-step sign-in again. Use this only when they lost their phone.`,
                            confirmLabel: "Reset 2FA",
                          }}
                        />
                      ) : (
                        <small>—</small>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        A super admin can reset two-step sign-in for an admin who lost their phone. Every reset is
        written to the audit log.
      </p>
    </>
  );
}
