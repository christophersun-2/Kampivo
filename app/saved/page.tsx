import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, favorites, listingImages, listings, users } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { toggleFavoriteAction } from "@/app/actions/favorites";
import { ListingCard, type CardListing } from "@/components/ListingCard";
import { Crumb, EmptyState } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { HeartIcon } from "@/components/icons";
import type { ConditionKey } from "@/src/lib/format";
import { verificationIsCurrent } from "@/src/lib/verification";

export const metadata: Metadata = { title: "Saved items" };

export default async function SavedPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin");

  const rows = await db
    .select({
      id: listings.id,
      title: listings.title,
      priceKobo: listings.priceKobo,
      category: listings.category,
      condition: listings.condition,
      location: listings.location,
      status: listings.status,
      sellerName: users.fullName,
      sellerVerifiedAt: users.studentVerifiedAt,
      sellerVerificationExpiresAt: users.studentVerificationExpiresAt,
      campusName: campuses.name,
      savedAt: favorites.createdAt,
    })
    .from(favorites)
    .innerJoin(listings, eq(listings.id, favorites.listingId))
    .innerJoin(users, eq(users.id, listings.sellerId))
    .leftJoin(campuses, eq(campuses.id, listings.campusId))
    .where(and(eq(favorites.userId, user.id), ne(listings.status, "REMOVED")))
    .orderBy(desc(favorites.createdAt));

  const ids = rows.map((row) => row.id);
  const images = ids.length
    ? await db
        .select({ listingId: listingImages.listingId, objectKey: listingImages.objectKey })
        .from(listingImages)
        .where(inArray(listingImages.listingId, ids))
        .orderBy(asc(listingImages.position))
    : [];
  const cover = new Map<string, string>();
  for (const image of images) {
    if (!cover.has(image.listingId)) cover.set(image.listingId, image.objectKey);
  }

  return (
    <div>
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: "Saved" }]} />

      <div className="page-head">
        <div>
          <span className="eyebrow">Your shortlist</span>
          <h1>Saved items</h1>
          <p>Keep an eye on the things you like. The seller sees nothing.</p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/messages">
            My messages
          </Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<HeartIcon />}
          title="Nothing saved yet"
          description="Press Save on a listing to keep it here while you decide."
          action={
            <Link className="primary" href="/">
              Browse listings
            </Link>
          }
        />
      ) : (
        <div className="grid">
          {rows.map((row) => {
            const card: CardListing = {
              id: row.id,
              title: row.title,
              priceKobo: row.priceKobo,
              category: row.category,
              condition: row.condition as ConditionKey,
              location: row.location,
              sellerName: row.sellerName,
              sellerVerified: verificationIsCurrent(row.sellerVerifiedAt, row.sellerVerificationExpiresAt),
              campusName: row.campusName,
              imageKey: cover.get(row.id) ?? null,
            };
            return (
              <div key={row.id} className="saved-item">
                <ListingCard listing={card} />
                <div className="saved-foot">
                  {row.status !== "ACTIVE" && <span className="badge outline">{row.status.toLowerCase()}</span>}
                  <form
                    action={async (formData: FormData) => {
                      "use server";
                      await toggleFavoriteAction({}, formData);
                    }}
                  >
                    <input type="hidden" name="listingId" value={row.id} />
                    <SubmitButton className="btn small" pendingLabel="Removing…">
                      Remove
                    </SubmitButton>
                  </form>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
