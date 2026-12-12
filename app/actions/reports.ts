"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { listings, conversations, reports, users } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { rateLimit } from "@/src/lib/rate-limit";
import { newId } from "@/src/lib/crypto";

export type ReportState = { ok?: string; error?: string };

const REPORT_REASONS = [
  "Scam or fraud",
  "Stolen or fake item",
  "Wrong price or misleading details",
  "Prohibited item",
  "Harassment or abuse",
  "Other",
] as const;

const schema = z.object({
  targetType: z.enum(["LISTING", "USER", "CONVERSATION"]),
  listingId: z.string().trim().max(80).optional().default(""),
  reportedUserId: z.string().trim().max(80).optional().default(""),
  conversationId: z.string().trim().max(80).optional().default(""),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional().default(""),
});

/**
 * A signed-in student reports a listing or a seller. The reporter must be
 * signed in, cannot report their own listing or themselves, and the target
 * must exist. Reports go to the moderator queue in the admin panel.
 */
export async function submitReportAction(
  _prev: ReportState,
  formData: FormData,
): Promise<ReportState> {
  let reporter;
  try {
    reporter = await requireUser();
  } catch {
    return { error: "Sign in to send a report." };
  }
  if (reporter.role === "ADMIN") {
    return { error: "Admin accounts do not send reports. Use the admin panel." };
  }
  if (!(await rateLimit(`report:${reporter.id}`, 10, 60 * 60 * 1000)).ok) {
    return { error: "You have sent many reports. Wait an hour and try again." };
  }

  const parsed = schema.safeParse({
    targetType: formData.get("targetType"),
    listingId: formData.get("listingId") ?? "",
    reportedUserId: formData.get("reportedUserId") ?? "",
    conversationId: formData.get("conversationId") ?? "",
    reason: formData.get("reason"),
    details: formData.get("details") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the report and try again." };
  }

  const { targetType, listingId, reportedUserId, conversationId, reason, details } = parsed.data;

  try {
    let resolvedListingId: string | null = null;
    let resolvedUserId: string | null = null;
    let resolvedConversationId: string | null = null;

    if (targetType === "LISTING") {
      if (!listingId) return { error: "Choose the listing to report." };
      const rows = await db
        .select({ id: listings.id, sellerId: listings.sellerId })
        .from(listings)
        .where(eq(listings.id, listingId))
        .limit(1);
      const listing = rows[0];
      if (!listing) return { error: "That listing no longer exists." };
      if (listing.sellerId === reporter.id) {
        return { error: "You cannot report your own listing." };
      }
      resolvedListingId = listing.id;
      resolvedUserId = listing.sellerId;
    } else if (targetType === "USER") {
      if (!reportedUserId) return { error: "Choose the seller to report." };
      if (reportedUserId === reporter.id) {
        return { error: "You cannot report yourself." };
      }
      const rows = await db
        .select({ id: users.id, role: users.role, adminRole: users.adminRole })
        .from(users)
        .where(eq(users.id, reportedUserId))
        .limit(1);
      const target = rows[0];
      if (!target) return { error: "That account no longer exists." };
      if (target.role === "ADMIN" || target.adminRole) {
        return { error: "Admin accounts cannot be reported here." };
      }
      resolvedUserId = target.id;
    } else if (targetType === "CONVERSATION") {
      if (!conversationId) return { error: "Choose the conversation to report." };
      const rows = await db.select({ id: conversations.id, buyerId: conversations.buyerId, sellerId: conversations.sellerId, listingId: conversations.listingId }).from(conversations).where(eq(conversations.id, conversationId)).limit(1);
      const conv = rows[0];
      if (!conv) return { error: "That conversation no longer exists." };
      if (conv.buyerId !== reporter.id && conv.sellerId !== reporter.id) return { error: "You can only report a conversation you are part of." };
      resolvedConversationId = conv.id;
      resolvedListingId = conv.listingId;
      resolvedUserId = conv.buyerId === reporter.id ? conv.sellerId : conv.buyerId;
    }

    await db.insert(reports).values({
      id: newId(),
      reporterId: reporter.id,
      targetType,
      listingId: resolvedListingId,
      conversationId: resolvedConversationId,
      reportedUserId: resolvedUserId,
      reason,
      details: details || null,
    });
  } catch (err) {
    console.error("[report submit] failed", err);
    return { error: "The report could not be sent. Try again." };
  }

  revalidatePath("/admin");
  return { ok: "Thank you. A moderator will review this report." };
}
