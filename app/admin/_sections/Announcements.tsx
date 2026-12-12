import { desc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { announcements, campuses, users } from "@/src/db/schema";
import { sendAnnouncementAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { EmptyState } from "@/components/ui";
import { MegaphoneIcon } from "@/components/icons";

export async function AnnouncementsSection() {
  const campusRows = await db.select().from(campuses).orderBy(campuses.name);
  const recent = await db
    .select({ id: announcements.id, title: announcements.title, body: announcements.body, campusId: announcements.campusId, createdAt: announcements.createdAt, campusName: campuses.name, sender: users.fullName })
    .from(announcements)
    .leftJoin(campuses, eq(campuses.id, announcements.campusId))
    .leftJoin(users, eq(users.id, announcements.createdById))
    .orderBy(desc(announcements.createdAt))
    .limit(10);

  const audienceRows = await db.select({ id: users.id }).from(users).where(eq(users.role, "BUYER"));
  const totalStudents = audienceRows.length;

  return (
    <>
      <div className="admin-note">
        <MegaphoneIcon />
        <span>
          Send one message to all students, or only to students at one university. Each student gets it in their notifications.
        </span>
      </div>

      <div className="table-card" style={{ padding: 18 }}>
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Send an announcement</h2>
        <ActionForm action={sendAnnouncementAction} label="Send announcement" variant="primary" align="start" confirm={{ title: "Send this announcement?", body: "Every chosen student gets a notification with this title and message. This cannot be unsent.", confirmLabel: "Send now" }}>
          <input name="title" placeholder="Title, e.g. Marketplace closed today" required maxLength={120} aria-label="Announcement title" style={{ minWidth: 240 }} />
          <select name="campusId" defaultValue="" aria-label="Send to">
            <option value="">All universities</option>
            {campusRows.map((c) => (
              <option key={c.id} value={c.id}>{c.name} only{c.isActive ? "" : " (closed)"}</option>
            ))}
          </select>
          <textarea name="body" placeholder="Write the announcement message" required minLength={10} maxLength={1000} rows={3} aria-label="Announcement message" style={{ width: "100%", minWidth: 280 }} />
        </ActionForm>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          Active student accounts at the moment: check the Users tab for the exact count. Closed universities can still receive an announcement to their existing students.
        </p>
      </div>

      <div className="table-card">
        <div className="table-head">
          <div>
            <h2>Recent announcements</h2>
            <p>The last messages you sent. Total student accounts on record: {totalStudents}.</p>
          </div>
        </div>
        {recent.length === 0 ? (
          <EmptyState icon={<MegaphoneIcon size={20} />} title="No announcements yet" description="Send your first announcement above. It will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Announcement</th>
                  <th>Audience</th>
                  <th>Sent by</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Announcement">
                      <div className="cell-main">
                        <b>{row.title}</b>
                        <small className="wrap-text">{row.body}</small>
                      </div>
                    </td>
                    <td data-label="Audience">{row.campusName ? `${row.campusName} only` : "All universities"}</td>
                    <td data-label="Sent by">{row.sender ?? "System"}</td>
                    <td data-label="When"><small>{row.createdAt.toLocaleString("en-NG")}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
