import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, count, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/src/lib/db";
import { conversations, listings, messages, users } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { Crumb, EmptyState } from "@/components/ui";
import { AlertIcon, MessageIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Messages" };

function timeLabel(date: Date) {
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

export default async function MessagesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin");

  const buyer = alias(users, "buyer");
  const seller = alias(users, "seller");

  const rows = await db
    .select({
      id: conversations.id,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      lastMessageAt: conversations.lastMessageAt,
      buyerName: buyer.fullName,
      sellerName: seller.fullName,
      listingId: listings.id,
      listingTitle: listings.title,
    })
    .from(conversations)
    .innerJoin(buyer, eq(buyer.id, conversations.buyerId))
    .innerJoin(seller, eq(seller.id, conversations.sellerId))
    .leftJoin(listings, eq(listings.id, conversations.listingId))
    .where(or(eq(conversations.buyerId, user.id), eq(conversations.sellerId, user.id)))
    .orderBy(desc(conversations.lastMessageAt));

  const ids = rows.map((row) => row.id);

  const [lastRows, unreadRows] = await Promise.all([
    ids.length
      ? db
          .select({ conversationId: messages.conversationId, body: messages.body, senderId: messages.senderId })
          .from(messages)
          .where(inArray(messages.conversationId, ids))
          .orderBy(desc(messages.createdAt))
          .limit(ids.length * 20)
      : Promise.resolve([]),
    ids.length
      ? db
          .select({ conversationId: messages.conversationId, total: count() })
          .from(messages)
          .where(
            and(
              inArray(messages.conversationId, ids),
              isNull(messages.readAt),
              ne(messages.senderId, user.id),
            ),
          )
          .groupBy(messages.conversationId)
      : Promise.resolve([]),
  ]);

  const lastMessage = new Map<string, { body: string; mine: boolean }>();
  for (const message of lastRows) {
    if (!lastMessage.has(message.conversationId)) {
      lastMessage.set(message.conversationId, {
        body: message.body,
        mine: message.senderId === user.id,
      });
    }
  }
  const unread = new Map(unreadRows.map((row) => [row.conversationId, Number(row.total)]));

  return (
    <div>
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: "Messages" }]} />

      <div className="page-head">
        <div>
          <span className="eyebrow">Your conversations</span>
          <h1>Messages</h1>
          <p>Talk to buyers and sellers before you meet. Keep the price and meeting point in writing.</p>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<MessageIcon />}
          title="No messages yet"
          description="Open a listing and press “Message seller”. Your conversations will appear here."
          action={
            <Link className="primary" href="/">
              Browse listings
            </Link>
          }
        />
      ) : (
        <div className="inbox">
          {rows.map((row) => {
            const otherName = row.buyerId === user.id ? row.sellerName : row.buyerName;
            const last = lastMessage.get(row.id);
            const unreadCount = unread.get(row.id) ?? 0;
            return (
              <Link className="inbox-row" href={`/messages/${row.id}`} key={row.id}>
                <span className="profile-avatar">{otherName.trim().slice(0, 1).toUpperCase()}</span>
                <span className="inbox-main">
                  <span className="inbox-top">
                    <b>{otherName}</b>
                    <time dateTime={row.lastMessageAt.toISOString()}>{timeLabel(row.lastMessageAt)}</time>
                  </span>
                  {row.listingTitle && <span className="inbox-listing">{row.listingTitle}</span>}
                  <span className="inbox-preview">
                    {last ? `${last.mine ? "You: " : ""}${last.body}` : "No messages yet."}
                  </span>
                </span>
                {unreadCount > 0 && (
                  <span className="badge-count" aria-label={`${unreadCount} unread`}>
                    {unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      )}

      <div className="card" style={{ marginTop: 20 }}>
        <div className="inline" style={{ gap: 8, color: "var(--muted)", fontSize: 12.5 }}>
          <AlertIcon size={15} />
          <span>Kampivo staff never ask for your password or your Student ID photo in a chat.</span>
        </div>
      </div>
    </div>
  );
}
