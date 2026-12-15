"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { listings, conversations, notifications, reports, users } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { rateLimit } from "@/src/lib/rate-limit";
import { newId } from "@/src/lib/crypto";
import { alertAdmins } from "@/src/lib/alerts";
import { CACHE_TAGS } from "@/src/lib/cache";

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

    // Enough different people reported this item: hide it until a moderator
    // decides. The seller is told, and the admins get one alert.
    if (resolvedListingId) {
      await hideReportedListing(resolvedListingId, reporter.id);
    }
  } catch (err) {
    console.error("[report submit] failed", err);
    return { error: "The report could not be sent. Try again." };
  }

  revalidatePath("/admin");
  return { ok: "Thank you. A moderator will review this report." };
}

/** How many different reporters hide a listing. Change with REPORT_AUTO_HIDE_COUNT. */
function autoHideThreshold(): number {
  const value = Number(process.env.REPORT_AUTO_HIDE_COUNT || "3");
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : 3;
}

async function hideReportedListing(listingId: string, reporterId: string): Promise<void> {
  try {
    const countRows = await db
      .select({ reporters: sql<number>`count(distinct ${reports.reporterId})` })
      .from(reports)
      .where(
        and(
          eq(reports.listingId, listingId),
          eq(reports.targetType, "LISTING"),
          eq(reports.status, "OPEN"),
        ),
      );
    const reporters = Number(countRows[0]?.reporters ?? 0);
    if (reporters < autoHideThreshold()) return;

    const rows = await db
      .select({ title: listings.title, sellerId: listings.sellerId, status: listings.status })
      .from(listings)
      .where(eq(listings.id, listingId))
      .limit(1);
    const listing = rows[0];
    if (!listing || !["ACTIVE", "PENDING"].includes(listing.status)) return;

    const changed = await db
      .update(listings)
      .set({ status: "PAUSED", updatedAt: new Date() })
      .where(and(eq(listings.id, listingId), inArray(listings.status, ["ACTIVE", "PENDING"])))
      .returning({ id: listings.id });
    if (changed.length === 0) return;

    await db.insert(notifications).values({
      id: newId(),
      userId: listing.sellerId,
      type: "MODERATION",
      title: "Listing hidden while we check reports",
      body: `\u201c${listing.title}\u201d is hidden until a moderator reviews the reports about it. You will get a message with the decision.`,
      link: "/dashboard#listings",
    });

    await alertAdmins({
      key: `auto-hide:${listingId}`,
      subject: "Listing hidden after reports",
      text: [
        `Listing: ${listing.title}`,
        `Listing id: ${listingId}`,
        `Open reports from different people: ${reporters}`,
        `Last reporter id: ${reporterId}`,
        "",
        "The listing is paused. Open Admin > Reports and decide.",
      ].join("\n"),
    });

    revalidateTag(CACHE_TAGS.listingCounts);
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath(`/listing/${listingId}`);
  } catch (error) {
    // A hide problem never fails the report that the student just sent.
    console.error("[report] auto-hide failed", error);
  }
}
