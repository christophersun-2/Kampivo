import "server-only";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/src/lib/db";
import {
  campuses,
  listings,
  notifications,
  savedSearchMatches,
  savedSearches,
  users,
} from "@/src/db/schema";
import { newId } from "./crypto";
import { verificationIsCurrent } from "./verification";

/**
 * Tell buyers whose saved search matches a listing that just went live.
 * A match is recorded first, so the same listing never sends the same search
 * two notifications. Any error is logged and never blocks the approval.
 */
export async function notifySavedSearchesForListing(listingId: string): Promise<number> {
  try {
    const listingRows = await db
      .select({
        id: listings.id,
        sellerId: listings.sellerId,
        title: listings.title,
        description: listings.description,
        priceKobo: listings.priceKobo,
        category: listings.category,
        campusSlug: campuses.slug,
        condition: listings.condition,
        status: listings.status,
      })
      .from(listings)
      .leftJoin(campuses, eq(campuses.id, listings.campusId))
      .where(eq(listings.id, listingId))
      .limit(1);
    const listing = listingRows[0];
    if (!listing || listing.status !== "ACTIVE") return 0;

    const sellerRows = await db
      .select({
        studentVerifiedAt: users.studentVerifiedAt,
        studentVerificationExpiresAt: users.studentVerificationExpiresAt,
      })
      .from(users)
      .where(eq(users.id, listing.sellerId))
      .limit(1);
    const seller = sellerRows[0];
    const sellerVerified = !!seller &&
      verificationIsCurrent(seller.studentVerifiedAt, seller.studentVerificationExpiresAt);

    const conditions = [
      ne(savedSearches.userId, listing.sellerId),
      or(
        eq(savedSearches.query, ""),
        sql`position(lower(${savedSearches.query}) in lower(${listing.title})) > 0`,
        sql`position(lower(${savedSearches.query}) in lower(${listing.description})) > 0`,
      )!,
      or(eq(savedSearches.category, ""), eq(savedSearches.category, listing.category))!,
      or(eq(savedSearches.campusSlug, ""), eq(savedSearches.campusSlug, listing.campusSlug ?? ""))!,
      or(eq(savedSearches.condition, ""), eq(savedSearches.condition, listing.condition))!,
      or(isNull(savedSearches.minKobo), sql`${savedSearches.minKobo} <= ${listing.priceKobo}`)!,
      or(isNull(savedSearches.maxKobo), sql`${savedSearches.maxKobo} >= ${listing.priceKobo}`)!,
    ];
    // A "verified sellers only" search skips a seller whose check has ended.
    if (!sellerVerified) conditions.push(eq(savedSearches.verifiedOnly, false));

    const matches = await db
      .select({ id: savedSearches.id, userId: savedSearches.userId })
      .from(savedSearches)
      .where(and(...conditions))
      .limit(500);

    if (matches.length === 0) return 0;
    const userIdBySearch = new Map(matches.map((search) => [search.id, search.userId]));

    // One transaction: a match row and its notification go together, so a
    // failure never leaves a match that can no longer notify the buyer.
    try {
      return await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(savedSearchMatches)
          .values(matches.map((search) => ({ savedSearchId: search.id, listingId: listing.id })))
          .onConflictDoNothing()
          .returning({ savedSearchId: savedSearchMatches.savedSearchId });
        if (inserted.length === 0) return 0;

        const values = inserted.flatMap((row) => {
          const userId = userIdBySearch.get(row.savedSearchId);
          if (!userId) return [];
          return [
            {
              id: newId(),
              userId,
              type: "SYSTEM" as const,
              title: "New listing matches your saved search",
              body: `“${listing.title}” is now live on the marketplace.`,
              link: `/listing/${listing.id}`,
            },
          ];
        });
        if (values.length > 0) await tx.insert(notifications).values(values);
        return values.length;
      });
    } catch (error) {
      console.error("[saved-searches] notify failed", error);
      return 0;
    }
  } catch (error) {
    console.error("[saved-searches] notify failed", error);
    return 0;
  }
}

