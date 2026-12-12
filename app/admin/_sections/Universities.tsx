import { and, count, eq, gte } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, listings, studentVerifications, users } from "@/src/db/schema";
import { createUniversityAction, toggleUniversityActiveAction, updateUniversityAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { BuildingIcon } from "@/components/icons";
import { getParam, type SearchParams } from "@/app/admin/_lib/query";
import { statusClass, statusText } from "@/app/admin/_lib/status";

const DAY = 24 * 60 * 60 * 1000;

export async function UniversitiesSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q").toLowerCase();
  const weekAgo = new Date(Date.now() - 7 * DAY);

  const rows = await db.select().from(campuses).orderBy(campuses.name);
  const filtered = q ? rows.filter((r) => `${r.name} ${r.institution} ${r.city} ${r.state}`.toLowerCase().includes(q)) : rows;

  const stats = new Map<string, { users: number; activeListings: number; pendingIds: number; newUsers: number }>();
  for (const row of rows) {
    const [u, l, v, n] = await Promise.all([
      db.select({ value: count() }).from(users).where(eq(users.campusId, row.id)),
      db.select({ value: count() }).from(listings).where(and(eq(listings.campusId, row.id), eq(listings.status, "ACTIVE"))),
      db.select({ value: count() }).from(studentVerifications).where(and(eq(studentVerifications.campusId, row.id), eq(studentVerifications.status, "PENDING"))),
      db.select({ value: count() }).from(users).where(and(eq(users.campusId, row.id), gte(users.createdAt, weekAgo))),
    ]);
    stats.set(row.id, { users: Number(u[0]?.value ?? 0), activeListings: Number(l[0]?.value ?? 0), pendingIds: Number(v[0]?.value ?? 0), newUsers: Number(n[0]?.value ?? 0) });
  }

  const openCount = rows.filter((r) => r.isActive).length;

  return (
    <>
      <div className="admin-note">
        <BuildingIcon />
        <span>
          Launch in stages. {openCount} universit{openCount === 1 ? "y is" : "ies are"} open now. Open one university at a
          time, watch it grow, then open the next. Closed universities keep old listings but take no new students.
        </span>
      </div>

      <AdminToolbar tab="universities" q={getParam(sp, "q")} placeholder="Search name, city, or state" />

      <div className="table-card" style={{ padding: 18 }}>
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Add a university</h2>
        <ActionForm action={createUniversityAction} label="Add university" variant="primary" align="start">
          <input name="name" placeholder="Short name, e.g. UNILAG" required maxLength={80} aria-label="Short name" />
          <input name="institution" placeholder="University of Lagos" required maxLength={160} aria-label="Full institution name" style={{ minWidth: 220 }} />
          <input name="city" placeholder="City" required maxLength={80} aria-label="City" />
          <input name="state" placeholder="State" required maxLength={80} aria-label="State" />
          <select name="isActive" defaultValue="false" aria-label="Open now">
            <option value="false">Keep closed</option>
            <option value="true">Open now</option>
          </select>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          Set “Open now” only when this university is part of the launch. Otherwise it stays closed.
        </p>
      </div>

      <div className="table-card">
        {filtered.length === 0 ? (
          <EmptyState icon={<BuildingIcon size={20} />} title="No universities match this search" description="Try another name, city, or state." />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>University</th>
                  <th className="num">Students</th>
                  <th className="num">New (7d)</th>
                  <th className="num">Live listings</th>
                  <th className="num">IDs waiting</th>
                  <th>Status</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const s = stats.get(row.id) ?? { users: 0, activeListings: 0, pendingIds: 0, newUsers: 0 };
                  return (
                    <tr key={row.id}>
                      <td data-label="University">
                        <div className="cell-main">
                          <b>{row.name}</b>
                          <small className="wrap-text">{row.institution}</small>
                          <small className="wrap-text">{row.city}, {row.state} · /{row.slug}</small>
                        </div>
                      </td>
                      <td data-label="Students" className="num">{s.users}</td>
                      <td data-label="New (7d)" className="num">{s.newUsers}</td>
                      <td data-label="Live listings" className="num">{s.activeListings}</td>
                      <td data-label="IDs waiting" className="num">{s.pendingIds > 0 ? s.pendingIds : "—"}</td>
                      <td data-label="Status">
                        <span className={statusClass(row.isActive ? "ACTIVE" : "PAUSED")}>{row.isActive ? statusText("ACTIVE") : "Closed"}</span>
                        <div><small>{row.isActive ? "Open for launch" : "Not launched yet"}</small></div>
                      </td>
                      <td data-label="Action" className="actions">
                        <ActionForm action={toggleUniversityActiveAction} fields={{ id: row.id }} label={row.isActive ? "Close" : "Open"} confirm={row.isActive ? { title: `Close ${row.name}?`, body: "New students cannot join this university. Existing listings stay visible, but no new accounts can pick this university.", confirmLabel: "Close university" } : undefined} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="table-card" style={{ padding: 18 }}>
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Edit names and places</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {filtered.map((row) => (
            <div key={row.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <b style={{ fontSize: 13 }}>{row.name}</b>
              <ActionForm action={updateUniversityAction} fields={{ id: row.id }} label="Save" align="start">
                <input name="name" defaultValue={row.name} required maxLength={80} aria-label={`Short name for ${row.slug}`} />
                <input name="institution" defaultValue={row.institution} required maxLength={160} aria-label={`Institution for ${row.slug}`} style={{ minWidth: 220 }} />
                <input name="city" defaultValue={row.city} required maxLength={80} aria-label={`City for ${row.slug}`} />
                <input name="state" defaultValue={row.state} required maxLength={80} aria-label={`State for ${row.slug}`} />
              </ActionForm>
            </div>
          ))}
          {filtered.length === 0 && <p className="muted" style={{ fontSize: 13 }}>No universities to edit.</p>}
        </div>
      </div>
    </>
  );
}
