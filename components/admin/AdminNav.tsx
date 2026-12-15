import Link from "next/link";
import { adminHref } from "@/app/admin/_lib/query";
import { AlertIcon, BanIcon, BuildingIcon, ClockIcon, FlagIcon, GridIcon, KeyIcon, LayersIcon, MegaphoneIcon, SettingsIcon, ShieldIcon, ShieldPlainIcon, StoreIcon, TagIcon, UsersIcon } from "@/components/icons";
import type { AdminTab } from "@/src/lib/auth";

const ICONS: Record<AdminTab, React.ReactNode> = {
  overview: <GridIcon />,
  verifications: <ShieldIcon />,
  listings: <TagIcon />,
  reports: <FlagIcon />,
  users: <UsersIcon />,
  deletions: <UsersIcon />,
  admins: <KeyIcon />,
  categories: <LayersIcon />,
  shops: <StoreIcon />,
  universities: <BuildingIcon />,
  announcements: <MegaphoneIcon />,
  settings: <SettingsIcon />,
  audit: <ClockIcon />,
  sessions: <UsersIcon />,
  limits: <AlertIcon />,
  diagnostics: <AlertIcon />,
  security: <ShieldPlainIcon />,
};

export const TAB_LABELS: Record<AdminTab, string> = {
  overview: "Overview",
  verifications: "Student IDs",
  listings: "Listings",
  reports: "Reports",
  users: "Users",
  deletions: "Deletions",
  admins: "Admins",
  categories: "Categories",
  shops: "Shops",
  universities: "Universities",
  announcements: "Announcements",
  settings: "Settings",
  audit: "Audit log",
  sessions: "Sign-ins",
  limits: "Attempt limits",
  diagnostics: "Errors",
  security: "Security",
};

export function AdminNav({
  tabs,
  active,
  pending,
  openReports = 0,
}: {
  tabs: AdminTab[];
  active: AdminTab;
  pending: number;
  openReports?: number;
}) {
  return (
    <nav className="admin-side" aria-label="Admin sections">
      <div className="admin-side-head">
        <span className="eyebrow">Administration</span>
        <b>Kampivo admin</b>
      </div>
      <div className="admin-nav">
        {tabs.map((tab) => (
          <Link
            key={tab}
            href={adminHref(tab)}
            className={tab === active ? "active" : ""}
            aria-current={tab === active ? "page" : undefined}
          >
            {ICONS[tab]}
            <span>{TAB_LABELS[tab]}</span>
            {tab === "verifications" && pending > 0 && <span className="count">{pending}</span>}
            {tab === "reports" && openReports > 0 && <span className="count">{openReports}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}
