import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/lib/auth";
import { readTwoFactorChallenge } from "@/src/lib/two-factor";
import { TwoStepForm } from "@/components/TwoStepForm";
import { ShieldIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Two-step sign-in" };

/**
 * Shown after a correct admin password when two-step sign-in is on.
 * No session exists yet, so this page only works while a challenge cookie
 * is present. The code check runs in a server action.
 */
export default async function TwoStepPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.adminRole ? "/admin" : "/dashboard");

  const challenge = await readTwoFactorChallenge();
  if (!challenge) redirect("/account");

  return (
    <div>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/">Marketplace</Link>
        <span aria-hidden="true">/</span>
        <Link href="/account">Account</Link>
        <span aria-hidden="true">/</span>
        <span>Two-step sign-in</span>
      </nav>

      <div className="auth-shell">
        <aside className="auth-aside">
          <span className="brand">
            kampi<span>vo</span>
          </span>
          <h1>One more step.</h1>
          <p>
            Your password was correct. Enter the 6-digit code from your authenticator app to open
            the admin panel.
          </p>
          <div className="auth-points">
            <div className="auth-point">
              <ShieldIcon />
              <span>A stolen password alone cannot open this admin account.</span>
            </div>
          </div>
        </aside>

        <div className="auth-panel">
          <TwoStepForm />
        </div>
      </div>
    </div>
  );
}
