import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, favorites, listingImages, listings, listingViews, users } from "@/src/db/schema";
import { getCurrentUser, isAdmin } from "@/src/lib/auth";
import { startConversationAction } from "@/app/actions/messages";
import { FavoriteButton } from "@/components/FavoriteButton";
import { ReportForm } from "@/components/ReportForm";
import { SafetyTips } from "@/components/SafetyTips";
import { ListingCard, type CardListing } from "@/components/ListingCard";
import { ListingGallery } from "@/components/ListingGallery";
import { Alert, Crumb } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CheckIcon, ClockIcon, MessageIcon, PhoneIcon, ShieldIcon } from "@/components/icons";
import { newId } from "@/src/lib/crypto";
import {
  categoryLabelFor,
  CONDITION_LABELS,
  formatNaira,
  type ConditionKey,
} from "@/src/lib/format";
import { getCategoryLabels } from "@/src/lib/categories";
import { verificationIsCurrent } from "@/src/lib/verification";

type PageProps = { params: Promise<{ id: string }> };

async function findListing(id: string) {
  const rows = await db
    .select({
      listing: listings,
      sellerName: users.fullName,
      sellerId: users.id,
      sellerPhone: users.phone,
      sellerVerifiedAt: users.studentVerifiedAt,
      sellerVerificationExpiresAt: users.studentVerificationExpiresAt,
      campusName: campuses.name,
      campusInstitution: campuses.institution,
    })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.sellerId))
    .leftJoin(campuses, eq(campuses.id, listings.campusId))
    .where(eq(listings.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  const row = await findListing(id);
  if (!row) return { title: "Listing not found" };
  const isOwner = currentUser?.id === row.sellerId;
  const expired = row.listing.status === "ACTIVE" && row.listing.expiresAt !== null && row.listing.expiresAt < new Date();
  if (!isOwner && !isAdmin(currentUser) && (row.listing.status !== "ACTIVE" || expired)) {
    return { title: "Listing not found" };
  }
  return {
    title: row.listing.title,
    description: row.listing.description.slice(0, 155),
  };
}

export default async function ListingPage({ params }: PageProps) {
  const { id } = await params;
  const user = await getCurrentUser();

  const row = await findListing(id);
  if (!row) notFound();

  const isOwner = user?.id === row.sellerId;
  const pastExpiry = row.listing.status === "ACTIVE" && row.listing.expiresAt !== null && row.listing.expiresAt < new Date();
  if (pastExpiry && !isOwner && !isAdmin(user)) {
    after(async () => {
      await db.update(listings).set({ status: "EXPIRED", updatedAt: new Date() }).where(eq(listings.id, id));
    });
    notFound();
  }
  if (row.listing.status !== "ACTIVE" && !isOwner && !isAdmin(user)) notFound();

  if (!isOwner) {
    after(async () => {
      await db
        .update(listings)
        .set({ viewCount: sql`${listings.viewCount} + 1` })
        .where(eq(listings.id, id));
      // Record the view for the signed-in buyer too, so the account page
      // can show real recent views. Owners and guests add nothing.
      if (user && user.role !== "ADMIN") {
        await db
          .insert(listingViews)
          .values({ id: newId(), userId: user.id, listingId: id, viewedAt: new Date() })
          .onConflictDoUpdate({
            target: [listingViews.userId, listingViews.listingId],
            set: { viewedAt: new Date() },
          });
      }
    });
  }

  const savedRows =
    user && !isOwner
      ? await db
          .select({ listingId: favorites.listingId })
          .from(favorites)
          .where(and(eq(favorites.userId, user.id), eq(favorites.listingId, id)))
          .limit(1)
      : [];
  const isSaved = savedRows.length > 0;

  const [images, more] = await Promise.all([
    db
      .select({ objectKey: listingImages.objectKey })
      .from(listingImages)
      .where(eq(listingImages.listingId, id))
      .orderBy(asc(listingImages.position)),
    db
      .select({
        id: listings.id,
        title: listings.title,
        priceKobo: listings.priceKobo,
        category: listings.category,
        condition: listings.condition,
        location: listings.location,
        sellerName: users.fullName,
        sellerVerifiedAt: users.studentVerifiedAt,
        sellerVerificationExpiresAt: users.studentVerificationExpiresAt,
        campusName: campuses.name,
      })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.sellerId))
      .leftJoin(campuses, eq(campuses.id, listings.campusId))
      .where(
        and(eq(listings.sellerId, row.sellerId), ne(listings.id, id), eq(listings.status, "ACTIVE")),
      )
      .orderBy(desc(listings.createdAt))
      .limit(4),
  ]);

  const moreIds = more.map((item) => item.id);
  const moreImages = moreIds.length
    ? await db
        .select({ listingId: listingImages.listingId, objectKey: listingImages.objectKey })
        .from(listingImages)
        .where(inArray(listingImages.listingId, moreIds))
        .orderBy(asc(listingImages.position))
    : [];
  const firstImage = new Map<string, string>();
  for (const image of moreImages) {
    if (!firstImage.has(image.listingId)) firstImage.set(image.listingId, image.objectKey);
  }

  const category = row.listing.category;
  const categoryLabels = await getCategoryLabels();
  const categoryLabel = categoryLabelFor(category, categoryLabels);
  const condition = row.listing.condition as ConditionKey;
  const listedOn = row.listing.createdAt.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <div>
      <Crumb
        items={[
          { label: "Marketplace", href: "/" },
          { label: categoryLabel, href: `/?category=${category}` },
          { label: row.listing.title },
        ]}
      />

      <div className="detail-grid">
        <div className="detail-media">
          <ListingGallery images={images.map((image) => image.objectKey)} title={row.listing.title} />
        </div>

        <div className="detail-lower">
          <section className="panel" style={{ marginBottom: 0 }}>
            <div className="panel-head">
              <h2>Description</h2>
            </div>
            <p className="detail-desc">{row.listing.description}</p>
          </section>

          <div className="table-card">
            <div className="table-head">
              <div>
                <h2>Item details</h2>
                <p>Information the seller listed for this item.</p>
              </div>
            </div>
            <dl className="specs" style={{ margin: 0, padding: "4px 18px 6px" }}>
              <div className="spec">
                <dt>Category</dt>
                <dd>{categoryLabel}</dd>
              </div>
              <div className="spec">
                <dt>Condition</dt>
                <dd>{CONDITION_LABELS[condition]}</dd>
              </div>
              <div className="spec">
                <dt>Pickup location</dt>
                <dd>{row.listing.location}</dd>
              </div>
              <div className="spec">
                <dt>Campus</dt>
                <dd>{row.campusName ?? "Not set"}</dd>
              </div>
              <div className="spec">
                <dt>Listed</dt>
                <dd>{listedOn}</dd>
              </div>
              <div className="spec">
                <dt>Views</dt>
                <dd>{row.listing.viewCount.toLocaleString("en-NG")}</dd>
              </div>
              <div className="spec">
                <dt>Available</dt>
                <dd>{row.listing.quantity > 1 ? `${row.listing.quantity} items` : "1 item"}</dd>
              </div>
              {row.listing.expiresAt && row.listing.status === "ACTIVE" && (
                <div className="spec">
                  <dt>Listed until</dt>
                  <dd>{row.listing.expiresAt.toLocaleDateString("en-NG")}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        <aside className="detail-aside">
          <div>
            <div className="detail-head">
              <span className="badge outline">{CONDITION_LABELS[condition]}</span>
              <h1 className="detailtitle">{row.listing.title}</h1>
              <div className="detail-meta">
                <span>{categoryLabel}</span>
                <span className="sep">·</span>
                <span>{row.listing.location}</span>
                {row.campusName && (
                  <>
                    <span className="sep">·</span>
                    <span>{row.campusName}</span>
                  </>
                )}
              </div>
            </div>

            <div className="detailprice">{formatNaira(row.listing.priceKobo)}</div>
            <div className="detail-price-note">
              <ClockIcon size={12} /> Listed {listedOn}
            </div>
          </div>

          <div className="card">
            <div className="sellerbox">
              <span className="profile-avatar">{row.sellerName.trim().slice(0, 1).toUpperCase()}</span>
              <div>
                <b>
                  <Link href={`/shop/${row.sellerId}`}>{row.sellerName}</Link>
                </b>
                <small>
                  {verificationIsCurrent(row.sellerVerifiedAt, row.sellerVerificationExpiresAt) ? (
                    <span className="verified-tick">
                      <CheckIcon />
                      Student ID verified
                    </span>
                  ) : (
                    "Student ID not verified"
                  )}
                  {row.campusInstitution ? ` · ${row.campusInstitution}` : ""}
                </small>
              </div>
            </div>
          </div>

          {isOwner ? (
            <div className="card contactbox">
              <h3>Your listing</h3>
              <p>Pause, edit or remove this listing from your dashboard.</p>
              <Link className="btn block" href="/dashboard">
                Manage listing
              </Link>
              {row.listing.status !== "REMOVED" && row.listing.status !== "SOLD" && (
                <Link className="btn block" href={`/listing/${row.listing.id}/edit`}>
                  Edit listing
                </Link>
              )}
            </div>
          ) : (
            <div className="card contactbox">
              <h3>Contact the seller</h3>
              {user && user.role !== "ADMIN" ? (
                <>
                  <p>Send a message or call to agree the price and a meeting point on campus.</p>
                  <form action={startConversationAction} style={{ marginBottom: 10 }}>
                    <input type="hidden" name="listingId" value={row.listing.id} />
                    <SubmitButton className="primary block" pendingLabel="Opening your chat…">
                      <MessageIcon />
                      Message seller
                    </SubmitButton>
                  </form>
                  {row.sellerPhone ? (
                    <a className="phone-link" href={`tel:${row.sellerPhone}`}>
                      <PhoneIcon />
                      {row.sellerPhone}
                    </a>
                  ) : (
                    <p style={{ margin: 0 }}>This seller has no phone number on file.</p>
                  )}
                  <FavoriteButton listingId={row.listing.id} saved={isSaved} />
                  <ReportForm targetType="LISTING" listingId={row.listing.id} />
                  <p className="seller-shop-link">
                    <Link href={`/shop/${row.sellerId}`}>See everything from this seller</Link>
                  </p>
                </>
              ) : user ? (
                <p style={{ margin: 0 }}>Admin accounts do not contact sellers.</p>
              ) : (
                <>
                  <p>The seller&apos;s phone number is shown to signed-in students.</p>
                  <Link className="primary block" href="/account">
                    Sign in to view
                  </Link>
                </>
              )}
            </div>
          )}

          <SafetyTips />

          <Alert tone="info">
            <b>Before you meet.</b> Agree the price first, meet in a public place on campus, and
            inspect the item before you pay. Online payment is not available yet, so pay the seller
            directly.
          </Alert>

          <div className="card">
            <div className="inline" style={{ gap: 8, color: "var(--muted)", fontSize: 12 }}>
              <ShieldIcon size={15} />
              <span>Student IDs are checked before a seller can publish listings.</span>
            </div>
          </div>
        </aside>
      </div>

      {more.length > 0 && (
        <>
          <div className="toolbar" style={{ marginTop: 40 }}>
            <div className="toolbar-left">
              <h2>More from {row.sellerName}</h2>
            </div>
            <Link className="btn small" href="/">
              Browse all
            </Link>
          </div>
          <div className="grid">
            {more.map((item) => (
              <ListingCard
                key={item.id}
                listing={{
                  id: item.id,
                  title: item.title,
                  priceKobo: item.priceKobo,
                  category: item.category,
                  categoryLabel: categoryLabels[item.category as string],
                  condition: item.condition as ConditionKey,
                  location: item.location,
                  sellerName: item.sellerName,
                  sellerVerified: verificationIsCurrent(item.sellerVerifiedAt, item.sellerVerificationExpiresAt),
                  campusName: item.campusName,
                  imageKey: firstImage.get(item.id) ?? null,
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
