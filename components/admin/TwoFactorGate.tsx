import QRCode from "qrcode";
import { getCurrentUserSecrets } from "@/src/lib/auth";
import { twoFactorUri } from "@/src/lib/two-factor";
import { confirmTwoFactorAction, startTwoFactorSetupAction } from "@/app/actions/admin-two-factor";
import { ActionForm } from "@/components/admin/ActionForm";
import { Panel } from "@/components/ui";
import { ShieldPlainIcon } from "@/components/icons";

/**
 * The gate that every admin must pass once: two-step sign-in.
 * It shows the QR code and the code field, and nothing else, until the admin
 * turns two-step sign-in on. No admin page is shown before that.
 */
export async function TwoFactorGate({ email }: { email: string }) {
  const secrets = await getCurrentUserSecrets();
  const secret = secrets?.twoFactorSecret ?? null;
  const qrDataUrl = secret
    ? await QRCode.toDataURL(twoFactorUri(email, secret), {
        margin: 1,
        width: 220,
        errorCorrectionLevel: "M",
      })
    : null;

  return (
    <div className="admin-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Admin safety</span>
          <h1>Turn on two-step sign-in</h1>
          <p>
            Every admin account must use two-step sign-in. It takes one minute. Until it is on, the
            admin panel stays closed.
          </p>
        </div>
      </div>

      <Panel
        title="Set up your authenticator app"
        description="Open Google Authenticator, Authy, Microsoft Authenticator or 1Password. Add an account, then scan the code."
      >
        {secret ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="inline" style={{ gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
              {qrDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qrDataUrl} width={220} height={220} alt="QR code for your authenticator app" />
              )}
              <div style={{ maxWidth: 380 }}>
                <p style={{ marginTop: 0 }}>
                  Scan the code with the app. Then type the 6-digit number the app shows below.
                </p>
                <p className="muted" style={{ fontSize: 12 }}>
                  Cannot scan? Type this key into the app:
                  <br />
                  <code style={{ wordBreak: "break-all" }}>{secret}</code>
                </p>
                <p className="muted" style={{ fontSize: 12 }}>
                  Keep the key somewhere safe. A super admin can reset two-step sign-in if you lose
                  your phone.
                </p>
              </div>
            </div>
            <ActionForm
              action={confirmTwoFactorAction}
              label="Turn on two-step sign-in"
              variant="primary"
              size="normal"
              align="start"
            >
              <label className="field">
                <span>6-digit code from the app</span>
                <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required placeholder="123456" />
              </label>
            </ActionForm>
          </div>
        ) : (
          <ActionForm
            action={startTwoFactorSetupAction}
            label="Show my QR code"
            variant="primary"
            size="normal"
            align="start"
          />
        )}
      </Panel>

      <div className="admin-note" style={{ marginTop: 16 }}>
        <ShieldPlainIcon />
        <span>
          Why this is required: an admin password alone would open Student ID photos and every
          account. The 6-digit code stops a stolen password from being enough.
        </span>
      </div>
    </div>
  );
}
