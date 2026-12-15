import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/src/lib/db";
import { conversations, listings, messages, userBlocks, users } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { Crumb, EmptyState } from "@/components/ui";
import { AlertIcon, MessageIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Messages" };

/** One page of the inbox. A busy seller never loads every conversation. */
const PAGE_SIZE = 25;

type Params = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function timeLabel(date: Date) {
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

export default async function MessagesPage({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin");

  const requestedPage = Number.parseInt(single((await searchParams).page), 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const buyer = alias(users, "buyer");
  const seller = alias(users, "seller");
  // A conversation is hidden while either person has blocked the other.
  const otherId = sql`case when ${conversations.buyerId} = ${user.id} then ${conversations.sellerId} else ${conversations.buyerId} end`;
  const notBlocked = sql`not exists (select 1 from ${userBlocks} where (${userBlocks.blockerId} = ${user.id} and ${userBlocks.blockedId} = ${otherId}) or (${userBlocks.blockerId} = ${otherId} and ${userBlocks.blockedId} = ${user.id}))`;

  const rows = await db
    .select({
      id: conversations.id,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      lastMessageAt: conversations.lastMessageAt,
      lastMessageBody: conversations.lastMessageBody,
      lastMessageSenderId: conversations.lastMessageSenderId,
      buyerName: buyer.fullName,
      sellerName: seller.fullName,
      listingTitle: listings.title,
    })
    .from(conversations)
    .innerJoin(buyer, eq(buyer.id, conversations.buyerId))
    .innerJoin(seller, eq(seller.id, conversations.sellerId))
    .leftJoin(listings, eq(listings.id, conversations.listingId))
    .where(and(or(eq(conversations.buyerId, user.id), eq(conversations.sellerId, user.id)), notBlocked))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);

  // One extra row tells us if an older page exists.
  const hasOlder = rows.length > PAGE_SIZE;
  const visible = rows.slice(0, PAGE_SIZE);
  const ids = visible.map((row) => row.id);

  const unreadRows = ids.length
    ? await db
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
    : [];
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

      {visible.length === 0 ? (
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
          {visible.map((row) => {
            const otherName = row.buyerId === user.id ? row.sellerName : row.buyerName;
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
                    {row.lastMessageBody
                      ? `${row.lastMessageSenderId === user.id ? "You: " : ""}${row.lastMessageBody}`
                      : "No messages yet."}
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

      {(page > 1 || hasOlder) && (
        <nav className="pager" aria-label="Inbox pages">
          {page > 1 ? (
            <Link className="btn small" href={page === 2 ? "/messages" : `/messages?page=${page - 1}`}>
              Newer
            </Link>
          ) : (
            <span className="btn small disabled">Newer</span>
          )}
          <span className="pager-state">Page {page}</span>
          {hasOlder ? (
            <Link className="btn small" href={`/messages?page=${page + 1}`}>
              Older
            </Link>
          ) : (
            <span className="btn small disabled">Older</span>
          )}
        </nav>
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
