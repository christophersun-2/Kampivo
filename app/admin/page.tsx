import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { listings, reports } from "@/src/db/schema";
import { studentVerifications } from "@/src/db/schema";
import { adminCan, getCurrentUser, isAdmin, type AdminTab } from "@/src/lib/auth";
import { Crumb } from "@/components/ui";
import { AdminNav, TAB_LABELS } from "@/components/admin/AdminNav";
import { getTab, type SearchParams } from "@/app/admin/_lib/query";
import { OverviewSection } from "@/app/admin/_sections/Overview";
import { VerificationsSection } from "@/app/admin/_sections/Verifications";
import { ListingsSection } from "@/app/admin/_sections/Listings";
import { ReportsSection } from "@/app/admin/_sections/Reports";
import { UsersSection } from "@/app/admin/_sections/Users";
import { DeletionsSection } from "@/app/admin/_sections/Deletions";
import { AdminsSection } from "@/app/admin/_sections/Admins";
import { CategoriesSection } from "@/app/admin/_sections/Categories";
import { ShopsSection } from "@/app/admin/_sections/Shops";
import { UniversitiesSection } from "@/app/admin/_sections/Universities";
import { AnnouncementsSection } from "@/app/admin/_sections/Announcements";
import { AppSettingsSection } from "@/app/admin/_sections/AppSettings";
import { AuditSection } from "@/app/admin/_sections/Audit";
import { DiagnosticsSection } from "@/app/admin/_sections/Diagnostics";
import { SecuritySection } from "@/app/admin/_sections/Security";
import { SessionsSection } from "@/app/admin/_sections/Sessions";
import { LimitsSection } from "@/app/admin/_sections/Limits";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (!isAdmin(user)) redirect("/");

  const sp = await searchParams;
  const allowedTabs = (Object.keys(TAB_LABELS) as AdminTab[]).filter((tab) => adminCan(user, tab));
  if (allowedTabs.length === 0) redirect("/");

  const requested = getTab(sp);
  const tab: AdminTab = allowedTabs.includes(requested as AdminTab)
    ? (requested as AdminTab)
    : allowedTabs[0];

  const [pendingRow, openReportsRow, waitingRow] = await Promise.all([
    adminCan(user, "verifications")
      ? db
          .select({ value: count() })
          .from(studentVerifications)
          .where(eq(studentVerifications.status, "PENDING"))
      : Promise.resolve([{ value: 0 }]),
    adminCan(user, "reports")
      ? db
          .select({ value: count() })
          .from(reports)
          .where(eq(reports.status, "OPEN"))
      : Promise.resolve([{ value: 0 }]),
    adminCan(user, 'listings')
      ? db
          .select({ value: count() })
          .from(listings)
          .where(eq(listings.status, 'PENDING'))
      : Promise.resolve([{ value: 0 }]),
  ]);
  const pending = pendingRow[0]?.value ?? 0;
  const openReports = openReportsRow[0]?.value ?? 0;
  const waitingListings = waitingRow[0]?.value ?? 0;

  return (
    <div className="admin-page">
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: "Admin", href: "/admin" }, { label: TAB_LABELS[tab] }]} />

      <div className="page-head">
        <div>
          <span className="eyebrow">Operations</span>
          <h1>Admin panel</h1>
          <p>
            {user.fullName} · {user.adminRole?.replace(/_/g, " ").toLowerCase()} · {TAB_LABELS[tab]}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/">
            View marketplace
          </Link>
        </div>
      </div>

      <div className="admin-shell">
        <AdminNav tabs={allowedTabs} active={tab} pending={pending} openReports={openReports} />

        <div className="admin-main">
          {tab === "overview" && <OverviewSection pending={pending} openReports={openReports} waitingListings={waitingListings} />}
          {tab === "verifications" && <VerificationsSection sp={sp} />}
          {tab === "listings" && <ListingsSection sp={sp} />}
          {tab === "reports" && <ReportsSection sp={sp} />}
          {tab === "users" && <UsersSection sp={sp} currentUserId={user.id} />}
          {tab === "deletions" && <DeletionsSection sp={sp} />}
          {tab === "admins" && <AdminsSection currentUserId={user.id} />}
          {tab === "categories" && <CategoriesSection />}
          {tab === "shops" && <ShopsSection sp={sp} />}
          {tab === "universities" && <UniversitiesSection sp={sp} />}
          {tab === "announcements" && <AnnouncementsSection />}
          {tab === "settings" && <AppSettingsSection />}
          {tab === "audit" && <AuditSection sp={sp} />}
          {tab === "diagnostics" && <DiagnosticsSection sp={sp} />}
          {tab === "security" && <SecuritySection currentUserId={user.id} />}
          {tab === "sessions" && <SessionsSection sp={sp} />}
          {tab === "limits" && <LimitsSection sp={sp} />}
        </div>
      </div>
    </div>
  );
}
