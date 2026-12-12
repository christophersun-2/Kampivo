import Link from "next/link";
import { and, count, desc, eq, gte, isNotNull } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { adminAuditLog, campuses, listings, studentVerifications, users } from "@/src/db/schema";
import { adminHref } from "@/app/admin/_lib/query";
import { statusClass, statusText } from "@/app/admin/_lib/status";
import { StatCard } from "@/components/ui";
import { BuildingIcon, ClockIcon, FlagIcon, ShieldIcon, TagIcon, UsersIcon } from "@/components/icons";
import { formatNaira } from "@/src/lib/format";

const DAY = 24 * 60 * 60 * 1000;

export async function OverviewSection({ pending, openReports = 0, waitingListings = 0 }: { pending: number; openReports?: number; waitingListings?: number }) {
  const weekAgo = new Date(Date.now() - 7 * DAY);

  const [[activeListings], [verifiedStudents], [allUsers], [suspended], [newThisWeek], [oldestPending]] =
    await Promise.all([
      db.select({ value: count() }).from(listings).where(eq(listings.status, "ACTIVE")),
      db.select({ value: count() }).from(users).where(isNotNull(users.studentVerifiedAt)),
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(users).where(eq(users.status, "SUSPENDED")),
      db.select({ value: count() }).from(users).where(gte(users.createdAt, weekAgo)),
      db
        .select({ submittedAt: studentVerifications.submittedAt })
        .from(studentVerifications)
        .where(eq(studentVerifications.status, "PENDING"))
        .orderBy(studentVerifications.submittedAt)
        .limit(1),
    ]);

  const [waiting, activity, newest] = await Promise.all([
    db
      .select({
        id: studentVerifications.id,
        userName: users.fullName,
        institution: studentVerifications.institution,
        submittedAt: studentVerifications.submittedAt,
      })
      .from(studentVerifications)
      .innerJoin(users, eq(users.id, studentVerifications.userId))
      .where(eq(studentVerifications.status, "PENDING"))
      .orderBy(studentVerifications.submittedAt)
      .limit(4),
    db
      .select({
        id: adminAuditLog.id,
        action: adminAuditLog.action,
        createdAt: adminAuditLog.createdAt,
        actor: users.fullName,
      })
      .from(adminAuditLog)
      .leftJoin(users, eq(users.id, adminAuditLog.actorId))
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(6),
    db
      .select({
        id: listings.id,
        title: listings.title,
        status: listings.status,
        priceKobo: listings.priceKobo,
        seller: users.fullName,
      })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.sellerId))
      .orderBy(desc(listings.createdAt))
      .limit(5),
  ]);

  const campusRows = await db.select().from(campuses).orderBy(campuses.name);
  const campusStats = await Promise.all(
    campusRows.map(async (campus) => {
      const [[students], [liveListings], [pendingIds]] = await Promise.all([
        db.select({ value: count() }).from(users).where(eq(users.campusId, campus.id)),
        db.select({ value: count() }).from(listings).where(and(eq(listings.campusId, campus.id), eq(listings.status, "ACTIVE"))),
        db.select({ value: count() }).from(studentVerifications).where(and(eq(studentVerifications.campusId, campus.id), eq(studentVerifications.status, "PENDING"))),
      ]);
      return { id: campus.id, name: campus.name, institution: campus.institution, isActive: campus.isActive, students: Number(students.value ?? 0), liveListings: Number(liveListings.value ?? 0), pendingIds: Number(pendingIds.value ?? 0) };
    }),
  );

  const oldest = oldestPending?.submittedAt;
  const waitingSince = oldest
    ? oldest.toLocaleDateString("en-NG", { day: "numeric", month: "short" })
    : null;
  const oldestDays = oldest ? Math.floor((Date.now() - oldest.getTime()) / DAY) : 0;

  return (
    <>
      <div className="admin-priority">
        <div className="admin-priority-main">
          <span className="eyebrow">Needs a decision</span>
          <p className="admin-priority-value">{pending}</p>
          <p className="admin-priority-note">
            {pending === 0
              ? "No Student IDs are waiting. The queue is clear."
              : `Student ${pending === 1 ? "ID is" : "IDs are"} waiting for review${
                  waitingSince ? ` · oldest since ${waitingSince}` : ""
                }${oldestDays >= 2 ? ` (${oldestDays} days)` : ""}.`}
          </p>
        </div>
        <div className="admin-priority-actions">
          <Link className="primary" href={adminHref("verifications")}>
            <ShieldIcon />
            Review Student IDs
          </Link>
          <Link className="btn" href={adminHref("listings")}>
            <TagIcon />
            Review listings ({waitingListings})
          </Link>
          <Link className="btn" href={adminHref("reports")}>
            <FlagIcon />
            Open reports ({openReports})
          </Link>
          <Link className="btn" href={adminHref("audit")}>
            Audit log
          </Link>
        </div>
      </div>

      <div className="admin-kpis">
        <StatCard
          label="Active listings"
          value={activeListings.value}
          note="Live on the marketplace"
          icon={<TagIcon />}
        />
        <StatCard
          label="Waiting for review"
          value={waitingListings}
          note="Listings not live yet"
          icon={<ClockIcon />}
        />
        <StatCard
          label="Verified students"
          value={verifiedStudents.value}
          note="Approved to sell"
          icon={<ShieldIcon />}
        />
        <StatCard label="All accounts" value={allUsers.value} note="Buyers and sellers" icon={<UsersIcon />} />
        <StatCard
          label="Suspended"
          value={suspended.value}
          note={`${newThisWeek.value} new this week`}
          icon={<ClockIcon />}
        />
      </div>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>Universities at a glance</h2>
            <p>Students, live listings and waiting Student IDs by university. Open the Universities tab to launch a new one.</p>
          </div>
          <Link className="btn small" href={adminHref("universities")}>
            <BuildingIcon />
            Manage universities
          </Link>
        </div>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>University</th>
                <th className="num">Students</th>
                <th className="num">Live listings</th>
                <th className="num">IDs waiting</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {campusStats.map((row) => (
                <tr key={row.id}>
                  <td data-label="University">
                    <div className="cell-main">
                      <b>{row.name}</b>
                      <small className="wrap-text">{row.institution}</small>
                    </div>
                  </td>
                  <td data-label="Students" className="num">{row.students}</td>
                  <td data-label="Live listings" className="num">{row.liveListings}</td>
                  <td data-label="IDs waiting" className="num">{row.pendingIds > 0 ? row.pendingIds : "—"}</td>
                  <td data-label="Status">
                    <span className={row.isActive ? "badge good" : "badge neutral"}>{row.isActive ? "Open" : "Closed"}</span>
                  </td>
                </tr>
              ))}
              {campusStats.length === 0 && (
                <tr>
                  <td colSpan={5} data-label="">
                    <span className="muted">No universities yet.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="admin-cols">
        <section className="admin-card">
          <div className="admin-card-head">
            <div>
              <h2>Student IDs waiting</h2>
              <p>Oldest first. These sellers cannot publish until a decision is made.</p>
            </div>
            <Link className="btn small" href={adminHref("verifications")}>
              Open
            </Link>
          </div>
          {waiting.length === 0 ? (
            <p className="admin-empty-line">Nothing is waiting.</p>
          ) : (
            <ul className="admin-list">
              {waiting.map((row) => (
                <li key={row.id}>
                  <div>
                    <b>{row.userName}</b>
                    <small>{row.institution}</small>
                  </div>
                  <small>{row.submittedAt.toLocaleDateString("en-NG")}</small>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="admin-card">
          <div className="admin-card-head">
            <div>
              <h2>Recent admin activity</h2>
              <p>The last six recorded actions.</p>
            </div>
            <Link className="btn small" href={adminHref("audit")}>
              Full log
            </Link>
          </div>
          {activity.length === 0 ? (
            <p className="admin-empty-line">No admin actions yet.</p>
          ) : (
            <ul className="admin-list">
              {activity.map((row) => (
                <li key={row.id}>
                  <div>
                    <b>{row.action}</b>
                    <small>{row.actor ?? "System"}</small>
                  </div>
                  <small>{row.createdAt.toLocaleDateString("en-NG")}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>Newest listings</h2>
            <p>The five listings posted last.</p>
          </div>
          <Link className="btn small" href={adminHref("listings")}>
            All listings
          </Link>
        </div>
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Listing</th>
                <th>Seller</th>
                <th className="num">Price</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {newest.map((row) => (
                <tr key={row.id}>
                  <td data-label="Listing">
                    <Link href={`/listing/${row.id}`}>
                      <b>{row.title}</b>
                    </Link>
                  </td>
                  <td data-label="Seller">{row.seller}</td>
                  <td data-label="Price" className="num">
                    {formatNaira(row.priceKobo)}
                  </td>
                  <td data-label="Status">
                    <span className={statusClass(row.status)}>{statusText(row.status)}</span>
                  </td>
                </tr>
              ))}
              {newest.length === 0 && (
                <tr>
                  <td colSpan={4} data-label="">
                    <span className="muted">No listings yet.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
