import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { AuthForm } from "@/components/AuthForm";
import { CheckIcon, ShieldIcon, StoreIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Sign in" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.adminRole ? "/admin" : "/dashboard");

  const rows = await db
    .select({ id: campuses.id, name: campuses.name, institution: campuses.institution })
    .from(campuses)
    .where(eq(campuses.isActive, true))
    .orderBy(asc(campuses.name));

  return (
    <div>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/">Marketplace</Link>
        <span aria-hidden="true">/</span>
        <span>Account</span>
      </nav>

      <div className="auth-shell">
        <aside className="auth-aside">
          <span className="brand">
            kampi<span>vo</span>
          </span>
          <h1>Sell to students who know your campus.</h1>
          <p>
            Kampivo keeps campus trading simple. Verify your Student ID once, then post, sell and buy
            without strangers.
          </p>
          <div className="auth-points">
            <div className="auth-point">
              <ShieldIcon />
              <span>Student IDs are checked by our team before anyone sells.</span>
            </div>
            <div className="auth-point">
              <StoreIcon />
              <span>Trading stays on campus. Meet, inspect and pay in person.</span>
            </div>
            <div className="auth-point">
              <CheckIcon />
              <span>Contact the seller directly, with no middleman.</span>
            </div>
          </div>
        </aside>

        <div className="auth-panel">
          <AuthForm campuses={rows} mode="login" />
        </div>
      </div>
    </div>
  );
}
