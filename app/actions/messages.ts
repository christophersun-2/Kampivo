"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { conversations, listings, messages, notifications, userBlocks, users } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { newId } from "@/src/lib/crypto";
import { rateLimit } from "@/src/lib/rate-limit";

export type MessageState = { ok?: string; error?: string };

const bodySchema = z.string().trim().min(1, "Write a message first.").max(2000);

/** Open (or reuse) the conversation between the signed-in buyer and a seller. */
export async function startConversationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "ADMIN") throw new Error("FORBIDDEN");

  const listingId = String(formData.get("listingId") || "").trim();
  if (!listingId) return;

  const rows = await db
    .select({ id: listings.id, sellerId: listings.sellerId, status: listings.status })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);
  const listing = rows[0];
  if (!listing || listing.status !== "ACTIVE") return;
  if (listing.sellerId === user.id) redirect(`/listing/${listingId}`);

  const blockRows = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(
      and(
        eq(userBlocks.blockerId, listing.sellerId),
        eq(userBlocks.blockedId, user.id),
      ),
    )
    .limit(1);
  if (blockRows.length) redirect(`/listing/${listingId}`);

  const existing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.buyerId, user.id), eq(conversations.sellerId, listing.sellerId)))
    .limit(1);

  let conversationId = existing[0]?.id;
  if (!conversationId) {
    conversationId = newId();
    try {
      await db.insert(conversations).values({
        id: conversationId,
        listingId: listing.id,
        buyerId: user.id,
        sellerId: listing.sellerId,
      });
    } catch {
      // Another request made the same pair first; use that row.
      const again = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.buyerId, user.id), eq(conversations.sellerId, listing.sellerId)))
        .limit(1);
      conversationId = again[0]?.id;
      if (!conversationId) redirect(`/listing/${listingId}`);
    }
  }

  revalidatePath("/messages");
  redirect(`/messages/${conversationId}`);
}

/** Send a message in a conversation the signed-in user belongs to. */
export async function sendMessageAction(
  _prev: MessageState,
  formData: FormData,
): Promise<MessageState> {
  const user = await requireUser();
  if (user.role === "ADMIN") return { error: "Admins cannot post in student conversations." };

  const conversationId = String(formData.get("conversationId") || "").trim();
  const parsed = bodySchema.safeParse(formData.get("body"));
  if (!conversationId) return { error: "Choose a conversation first." };
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Write a message first." };
  }

  const allowed = await rateLimit(`message:${user.id}`, 30, 60 * 1000);
  if (!allowed.ok) return { error: "You are sending too fast. Wait a minute and try again." };

  const rows = await db
    .select({
      id: conversations.id,
      buyerId: conversations.buyerId,
      sellerId: conversations.sellerId,
      listingId: conversations.listingId,
      buyerName: users.fullName,
    })
    .from(conversations)
    .innerJoin(users, eq(users.id, conversations.buyerId))
    .where(
      and(
        eq(conversations.id, conversationId),
        or(eq(conversations.buyerId, user.id), eq(conversations.sellerId, user.id)),
      ),
    )
    .limit(1);

  const conversation = rows[0];
  if (!conversation) return { error: "This conversation is not yours." };

  const blockedRows = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(
      and(
        eq(userBlocks.blockerId, conversation.buyerId === user.id ? conversation.sellerId : conversation.buyerId),
        eq(userBlocks.blockedId, user.id),
      ),
    )
    .limit(1);
  if (blockedRows.length) return { error: "You cannot message this person. They blocked you." };

  const recipientId =
    conversation.buyerId === user.id ? conversation.sellerId : conversation.buyerId;

  try {
    await db.transaction(async (tx) => {
      await tx.insert(messages).values({
        id: newId(),
        conversationId: conversation.id,
        senderId: user.id,
        body: parsed.data,
      });
      // Keep the newest body on the conversation, so the inbox is one query.
      await tx
        .update(conversations)
        .set({
          lastMessageAt: new Date(),
          lastMessageBody: parsed.data,
          lastMessageSenderId: user.id,
        })
        .where(eq(conversations.id, conversation.id));
      await tx.insert(notifications).values({
        id: newId(),
        userId: recipientId,
        type: "SYSTEM",
        title: `New message from ${user.fullName}`,
        body: parsed.data.slice(0, 140),
        link: `/messages/${conversation.id}`,
      });
    });
  } catch (error) {
    console.error("[messages] send failed", error);
    return { error: "The message was not sent. Try again." };
  }

  revalidatePath(`/messages/${conversation.id}`);
  revalidatePath("/messages");
  return { ok: "sent" };
}


export type BlockState = { ok?: string; error?: string };

export async function toggleBlockAction(_prev: BlockState, formData: FormData): Promise<BlockState> {
  const user = await requireUser();
  if (user.role === "ADMIN") return { error: "Admin accounts do not use chat." };
  const otherId = String(formData.get("otherUserId") || "").trim();
  if (!otherId || otherId === user.id) return { error: "Choose a person to block." };
  const target = await db.select({ id: users.id }).from(users).where(eq(users.id, otherId)).limit(1);
  if (!target[0]) return { error: "That account no longer exists." };

  const existing = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, otherId)))
    .limit(1);

  try {
    if (existing[0]) {
      await db
        .delete(userBlocks)
        .where(and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedId, otherId)));
      revalidatePath("/messages");
      return { ok: "Unblocked. They can message you again." };
    }
    await db.insert(userBlocks).values({ id: newId(), blockerId: user.id, blockedId: otherId }).onConflictDoNothing();
  } catch (error) {
    console.error("[messages] block failed", error);
    return { error: "The block was not saved. Try again." };
  }
  revalidatePath("/messages");
  return { ok: "Blocked. They cannot message you and you will not see their new messages." };
}

