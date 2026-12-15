import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq, isNull, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/src/lib/db";
import { conversations, listings, messages, userBlocks, users } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { MessageComposer } from "@/components/MessageComposer";
import { BlockForm } from "@/components/BlockForm";
import { ReportForm } from "@/components/ReportForm";
import { Crumb } from "@/components/ui";
import { CheckIcon, ShieldIcon } from "@/components/icons";
import { formatNaira } from "@/src/lib/format";
import { verificationIsCurrent } from "@/src/lib/verification";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: PageProps) {
  const { id } = await params;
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
      buyerName: buyer.fullName,
      sellerName: seller.fullName,
      buyerVerifiedAt: buyer.studentVerifiedAt,
      buyerVerificationExpiresAt: buyer.studentVerificationExpiresAt,
      sellerVerifiedAt: seller.studentVerifiedAt,
      sellerVerificationExpiresAt: seller.studentVerificationExpiresAt,
      listingId: listings.id,
      listingTitle: listings.title,
      listingPrice: listings.priceKobo,
      listingStatus: listings.status,
    })
    .from(conversations)
    .innerJoin(buyer, eq(buyer.id, conversations.buyerId))
    .innerJoin(seller, eq(seller.id, conversations.sellerId))
    .leftJoin(listings, eq(listings.id, conversations.listingId))
    .where(
      and(
        eq(conversations.id, id),
        or(eq(conversations.buyerId, user.id), eq(conversations.sellerId, user.id)),
      ),
    )
    .limit(1);

  const conversation = rows[0];
  if (!conversation) notFound();

  // Opening the thread marks the other person's messages as read.
  await db
    .update(messages)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(messages.conversationId, id),
        ne(messages.senderId, user.id),
        isNull(messages.readAt),
      ),
    );

  const thread = await db
    .select({
      id: messages.id,
      senderId: messages.senderId,
      body: messages.body,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));

  const otherId = conversation.buyerId === user.id ? conversation.sellerId : conversation.buyerId;
  const blockRows = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(
      and(
        eq(userBlocks.blockerId, user.id),
        eq(userBlocks.blockedId, otherId),
      ),
    )
    .limit(1);
  const iBlockedThem = blockRows.length > 0;
  const theyBlockedMeRows = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(and(eq(userBlocks.blockerId, otherId), eq(userBlocks.blockedId, user.id)))
    .limit(1);
  const theyBlockedMe = theyBlockedMeRows.length > 0;

  const otherName = conversation.buyerId === user.id ? conversation.sellerName : conversation.buyerName;
  const otherVerified =
    conversation.buyerId === user.id
      ? verificationIsCurrent(conversation.sellerVerifiedAt, conversation.sellerVerificationExpiresAt)
      : verificationIsCurrent(conversation.buyerVerifiedAt, conversation.buyerVerificationExpiresAt);

  return (
    <div>
      <Crumb
        items={[
          { label: "Marketplace", href: "/" },
          { label: "Messages", href: "/messages" },
          { label: otherName },
        ]}
      />

      <div className="page-head">
        <div>
          <span className="eyebrow">Conversation</span>
          <h1>{otherName}</h1>
          <p>
            {otherVerified ? (
              <span className="inline" style={{ gap: 5 }}>
                <CheckIcon size={13} /> Student ID verified
              </span>
            ) : (
              "Student ID not verified"
            )}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/messages">
            All messages
          </Link>
        </div>
      </div>

      {conversation.listingId && conversation.listingTitle && (
        <div className="card thread-context">
          <div>
            <small>About this listing</small>
            <b>{conversation.listingTitle}</b>
            {conversation.listingPrice !== null && <span>{formatNaira(conversation.listingPrice)}</span>}
          </div>
          <Link className="btn small" href={`/listing/${conversation.listingId}`}>
            Open listing
          </Link>
        </div>
      )}

      <section className="thread">
        {thread.length === 0 ? (
          <p className="muted" style={{ padding: 22, fontSize: 13 }}>
            No messages yet. Say hello and ask if the item is still available.
          </p>
        ) : (
          thread.map((message) => {
            const mine = message.senderId === user.id;
            return (
              <div className={`bubble-row ${mine ? "mine" : ""}`} key={message.id}>
                <div className="bubble">
                  <p>{message.body}</p>
                  <time dateTime={message.createdAt.toISOString()}>
                    {message.createdAt.toLocaleString("en-NG", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
              </div>
            );
          })
        )}
      </section>

      {iBlockedThem ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0, fontSize: 13 }}>You blocked {otherName}. You cannot send messages in this conversation while blocked.</p>
        </div>
      ) : theyBlockedMe ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p style={{ margin: 0, fontSize: 13 }}>{otherName} blocked you. You cannot send messages in this conversation.</p>
        </div>
      ) : (
        <MessageComposer conversationId={conversation.id} />
      )}

      <div style={{ marginTop: 12 }}>
        <BlockForm otherUserId={otherId} otherName={otherName} blocked={iBlockedThem} />
      </div>

      <div style={{ marginTop: 12 }}><ReportForm targetType="CONVERSATION" conversationId={conversation.id} /></div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="inline" style={{ gap: 8, color: "var(--muted)", fontSize: 12.5 }}>
          <ShieldIcon size={15} />
          <span>Meet in a public place on campus and inspect the item before you pay.</span>
        </div>
      </div>
    </div>
  );
}
