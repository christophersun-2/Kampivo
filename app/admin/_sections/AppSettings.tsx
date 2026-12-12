import { getAppSettings } from "@/src/lib/settings";
import { updateAppSettingsAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { SettingsIcon } from "@/components/icons";

export async function AppSettingsSection() {
  const settings = await getAppSettings();

  return (
    <>
      <div className="admin-note">
        <SettingsIcon />
        <span>
          These settings apply to the whole app at once. The site message shows at the top of every page.
          Closing registration stops new sign-ups but lets current students sign in.
        </span>
      </div>

      <div className="table-card" style={{ padding: 18 }}>
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>App settings</h2>
        <ActionForm action={updateAppSettingsAction} label="Save settings" variant="primary" align="start">
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              Site message (shows on every page)
              <input name="siteAnnouncement" defaultValue={settings.siteAnnouncement} maxLength={300} placeholder="Leave empty to hide" style={{ display: "block", width: "100%", marginTop: 6, height: 38, border: "1px solid var(--line-strong)", borderRadius: 6, padding: "0 10px" }} />
            </label>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              New listings expire after this many days
              <input name="defaultExpiryDays" type="number" min={1} max={365} defaultValue={settings.defaultListingExpiryDays} required style={{ display: "block", width: 140, marginTop: 6, height: 38, border: "1px solid var(--line-strong)", borderRadius: 6, padding: "0 10px" }} />
            </label>
            <label style={{ fontSize: 13, fontWeight: 600, display: "flex", gap: 8, alignItems: "center" }}>
              <select name="registrationOpen" defaultValue={settings.registrationOpen ? "true" : "false"}>
                <option value="true">Registration open</option>
                <option value="false">Registration closed</option>
              </select>
              <span>New sign-ups</span>
            </label>
          </div>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          New listings use the expiry days you set here. Sellers can still pause or remove a listing at any time.
        </p>
      </div>
    </>
  );
}
