import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, deletionRequests } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { Crumb, Panel } from "@/components/ui";
import { AvatarForm, PasswordForm, ProfileForm, ShopForm, ApplyToSellForm, DeletionRequestForm } from "@/components/ProfileForms";
import { CheckIcon } from "@/components/icons";
import { verificationIsCurrent } from "@/src/lib/verification";

export const metadata: Metadata = { title: "Account settings" };

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin");

  const campusRows = user.campusId
    ? await db.select().from(campuses).where(eq(campuses.id, user.campusId)).limit(1)
    : [];
  const campus = campusRows[0];
  const canSell = user.role === "SELLER" || user.role === "BOTH";
  const pendingDeletionRows = await db
    .select({ id: deletionRequests.id })
    .from(deletionRequests)
    .where(and(eq(deletionRequests.userId, user.id), eq(deletionRequests.status, "PENDING")))
    .limit(1);
  const hasPendingDeletion = pendingDeletionRows.length > 0;

  return (
    <div>
      <Crumb
        items={[
          { label: "Marketplace", href: "/" },
          { label: "My account", href: "/dashboard" },
          { label: "Settings" },
        ]}
      />

      <div className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Settings</h1>
          <p>Keep your name and phone number correct. Buyers use them to reach you.</p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/dashboard">
            Back to dashboard
          </Link>
        </div>
      </div>

      <div className="dash-grid">
        <div className="stack" style={{ gap: 20 }}>
          <Panel title="Profile" description="Your name and phone number appear on your listings and shop.">
            <ProfileForm fullName={user.fullName} phone={user.phone ?? ""} />
          </Panel>

          {canSell ? (
            <Panel title="Your shop" description="These details show on your public shop page. Buyers use them to trust and reach you.">
              <ShopForm
                shopName={user.shopName ?? ""}
                bio={user.bio ?? ""}
                shopLocation={user.shopLocation ?? ""}
                openHours={user.openHours ?? ""}
              />
            </Panel>
          ) : (
            <Panel title="Apply to sell" description="Add selling rights to this same account. Your saved items, chats and history stay the same. After you apply, verify your Student ID on your dashboard to post listings.">
              <div id="apply">
                <ApplyToSellForm />
              </div>
            </Panel>
          )}

          <Panel title="Password" description="Changing your password signs out every other device.">
            <PasswordForm />
          </Panel>

          <Panel title="Delete account" description="Ask an admin to delete your account. The account stays open until an admin approves.">
            <DeletionRequestForm pending={hasPendingDeletion} />
          </Panel>
        </div>

        <div className="dash-rail">
          <Panel title="Your photo">
            <div className="inline" style={{ gap: 14, marginBottom: 14 }}>
              {user.avatarKey ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="settings-avatar" src={`/api/files/${user.avatarKey}`} alt="" />
              ) : (
                <span className="profile-avatar settings-avatar-letter">
                  {user.fullName.trim().slice(0, 1).toUpperCase()}
                </span>
              )}
              <p className="sub" style={{ margin: 0 }}>
                A real photo helps buyers trust you. It is public while you sell.
              </p>
            </div>
            <AvatarForm hasPhoto={!!user.avatarKey} />
          </Panel>

          <Panel title="Account facts">
            <dl className="specs" style={{ margin: 0 }}>
              <div className="spec">
                <dt>Email</dt>
                <dd>{user.email}</dd>
              </div>
              <div className="spec">
                <dt>Campus</dt>
                <dd>{campus?.name ?? "Not set"}</dd>
              </div>
              <div className="spec">
                <dt>Account type</dt>
                <dd>
                  {user.role === "BOTH" ? "Buy and sell" : user.role === "SELLER" ? "Sell only" : "Buy only"}
                </dd>
              </div>
              <div className="spec">
                <dt>Student ID</dt>
                <dd>
                  {verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt) ? (
                    <span className="verified-tick">
                      <CheckIcon />
                      Verified
                    </span>
                  ) : canSell ? (
                    <Link href="/dashboard#verification">Not verified</Link>
                  ) : (
                    <Link href="#apply">Not required to buy</Link>
                  )}
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
