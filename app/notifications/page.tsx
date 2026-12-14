import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { notifications } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/actions/notifications";
import { Crumb, EmptyState } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { BellIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin");

  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  const unread = rows.filter((row) => !row.readAt).length;

  return (
    <div>
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: "Notifications" }]} />

      <div className="page-head">
        <div>
          <span className="eyebrow">Account activity</span>
          <h1>Notifications</h1>
          <p>
            {unread > 0
              ? `${unread} ${unread === 1 ? "notification is" : "notifications are"} unread.`
              : "You are all caught up."}
          </p>
        </div>
        {unread > 0 && (
          <div className="page-actions">
            <form action={markAllNotificationsReadAction}>
              <SubmitButton pendingLabel="Marking…">Mark all as read</SubmitButton>
            </form>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<BellIcon />}
          title="No notifications yet"
          description="Student ID decisions, listing moderation and new messages appear here."
          action={
            <Link className="primary" href="/">
              Browse listings
            </Link>
          }
        />
      ) : (
        <div className="notelist notecards">
          {rows.map((note) => (
            <div className={`note ${note.readAt ? "" : "unread"}`} key={note.id}>
              <span className="note-dot" />
              <div>
                <b>{note.title}</b>
                <p>{note.body}</p>
                <div className="note-foot">
                  <time dateTime={note.createdAt.toISOString()}>
                    {note.createdAt.toLocaleString("en-NG", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  {note.link && (
                    <Link className="btn small" href={note.link}>
                      Open
                    </Link>
                  )}
                  {!note.readAt && (
                    <form action={markNotificationReadAction}>
                      <input type="hidden" name="id" value={note.id} />
                      <SubmitButton className="btn small ghost" pendingLabel="Marking…">
                        Mark read
                      </SubmitButton>
                    </form>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
