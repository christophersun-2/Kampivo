import type { Metadata } from "next";
import { and, eq, isNull, ne, or, count } from "drizzle-orm";
import "./globals.css";
import { getCurrentUser } from "@/src/lib/auth";
import { db } from "@/src/lib/db";
import { conversations, messages, notifications } from "@/src/db/schema";
import { getAppSettings } from "@/src/lib/settings";
import { verificationIsCurrent } from "@/src/lib/verification";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Toaster } from "@/components/Toaster";
import { TextareaGrow } from "@/components/TextareaGrow";

export const metadata: Metadata = {
  title: {
    default: "Kampivo — Student marketplace",
    template: "%s · Kampivo",
  },
  description: "Buy and sell with verified students on your campus.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The shell must still show when the database is down. A database that
  // cannot answer is named once in the log; the visitor sees the page (or
  // its error screen), never a bare error with a reference number.
  let user: Awaited<ReturnType<typeof getCurrentUser>> = null;
  let appSettings: Awaited<ReturnType<typeof getAppSettings>> | null = null;
  try {
    user = await getCurrentUser();
    appSettings = await getAppSettings();
  } catch (error) {
    console.error("[layout] the database could not be read", error);
  }

  let unreadNotifications = 0;
  let unreadMessages = 0;

  if (user && user.role !== "ADMIN") {
    const [noteRows, messageRows] = await Promise.all([
      db
        .select({ total: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt))),
      db
        .select({ total: count() })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            isNull(messages.readAt),
            ne(messages.senderId, user.id),
            or(eq(conversations.buyerId, user.id), eq(conversations.sellerId, user.id)),
          ),
        ),
    ]);
    unreadNotifications = Number(noteRows[0]?.total ?? 0);
    unreadMessages = Number(messageRows[0]?.total ?? 0);
  }

  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader
          unreadNotifications={unreadNotifications}
          unreadMessages={unreadMessages}
          user={
            user
              ? {
                  id: user.id,
                  fullName: user.fullName,
                  email: user.email,
                  role: user.role,
                  adminRole: user.adminRole,
                  avatarKey: user.avatarKey,
                  verified: verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt),
                }
              : null
          }
        />
        {appSettings?.siteAnnouncement && (
          <div style={{ background: "var(--brand-strong)", color: "#fff", textAlign: "center", fontSize: 13, padding: "8px 16px" }} role="status">
            {appSettings.siteAnnouncement}
          </div>
        )}
        <main id="main">{children}</main>
        <SiteFooter />
        <Toaster />
        <TextareaGrow />
      </body>
    </html>
  );
}
