import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, listingImages, listings, users } from "@/src/db/schema";
import { ListingCard, type CardListing } from "@/components/ListingCard";
import { ReportForm } from "@/components/ReportForm";
import { getCurrentUser } from "@/src/lib/auth";
import { Crumb, EmptyState, StatCard } from "@/components/ui";
import { CheckIcon, GridIcon, TagIcon, EyeIcon, ShieldIcon } from "@/components/icons";
import type { ConditionKey } from "@/src/lib/format";
import { getCategoryLabels } from "@/src/lib/categories";

type PageProps = { params: Promise<{ id: string }> };

async function findSeller(id: string) {
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      avatarKey: users.avatarKey,
      createdAt: users.createdAt,
      verifiedAt: users.studentVerifiedAt,
      role: users.role,
      adminRole: users.adminRole,
      campusName: campuses.name,
      campusInstitution: campuses.institution,
      shopName: users.shopName,
      bio: users.bio,
      shopLocation: users.shopLocation,
      openHours: users.openHours,
    })
    .from(users)
    .leftJoin(campuses, eq(campuses.id, users.campusId))
    .where(eq(users.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const seller = await findSeller(id);
  if (!seller) return { title: "Shop not found" };
  return {
    title: `${seller.fullName}'s shop`,
    description: `Items from ${seller.fullName} on Kampivo.`,
  };
}

export default async function ShopPage({ params }: PageProps) {
  const { id } = await params;
  const viewer = await getCurrentUser();
  const seller = await findSeller(id);
  if (!seller || seller.adminRole || seller.role === "BUYER") notFound();

  const [rows, totals] = await Promise.all([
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
        campusName: campuses.name,
      })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.sellerId))
      .leftJoin(campuses, eq(campuses.id, listings.campusId))
      .where(and(eq(listings.sellerId, id), eq(listings.status, "ACTIVE")))
      .orderBy(desc(listings.createdAt))
      .limit(48),
    db
      .select({ total: count() })
      .from(listings)
      .where(and(eq(listings.sellerId, id), eq(listings.status, "ACTIVE"))),
  ]);

  const views = await db
    .select({ total: sql<number>`coalesce(sum(${listings.viewCount}), 0)` })
    .from(listings)
    .where(and(eq(listings.sellerId, id), eq(listings.status, "ACTIVE")));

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

  const categoryLabels = await getCategoryLabels();
  const total = Number(totals[0]?.total ?? 0);
  const totalViews = Number(views[0]?.total ?? 0);
  const joined = seller.createdAt.toLocaleDateString("en-NG", {
    month: "long",
    year: "numeric",
  });

  return (
    <div>
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: seller.fullName }]} />

      <div className="shop-head">
        {seller.avatarKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="shop-avatar" src={`/api/files/${seller.avatarKey}`} alt="" />
        ) : (
          <span className="profile-avatar shop-avatar-letter">
            {seller.fullName.trim().slice(0, 1).toUpperCase()}
          </span>
        )}
        <div>
          <span className="eyebrow">Seller shop</span>
          <h1>{seller.fullName}</h1>
          <div className="account-meta">
            {seller.verifiedAt ? (
              <span className="badge good">
                <CheckIcon />
                Student ID verified
              </span>
            ) : (
              <span className="badge">Student ID not verified</span>
            )}
            {seller.campusName && (
              <>
                <span className="sep">·</span>
                <span>{seller.campusName}</span>
              </>
            )}
            <span className="sep">·</span>
            <span>Joined {joined}</span>
          </div>
        </div>
      </div>

      {(seller.shopName || seller.bio || seller.shopLocation || seller.openHours) && (
        <div className="card" style={{ marginBottom: 16 }}>
          {seller.shopName && <h2 style={{ fontSize: 16, marginBottom: 6 }}>{seller.shopName}</h2>}
          {seller.bio && <p style={{ fontSize: 13.5, marginBottom: 8 }}>{seller.bio}</p>}
          <dl className="specs" style={{ margin: 0 }}>
            {seller.shopLocation && (
              <div className="spec">
                <dt>Pickup area</dt>
                <dd>{seller.shopLocation}</dd>
              </div>
            )}
            {seller.openHours && (
              <div className="spec">
                <dt>Opening hours</dt>
                <dd>{seller.openHours}</dd>
              </div>
            )}
            {seller.campusInstitution && (
              <div className="spec">
                <dt>University</dt>
                <dd>{seller.campusInstitution}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {viewer && viewer.id !== seller.id && viewer.role !== "ADMIN" && (
        <div style={{ marginBottom: 16 }}>
          <ReportForm targetType="USER" reportedUserId={seller.id} />
        </div>
      )}

      <div className="statgrid">
        <StatCard label="Active listings" value={total} icon={<TagIcon />} note="Available now" />
        <StatCard label="Listing views" value={totalViews.toLocaleString("en-NG")} icon={<EyeIcon />} note="Across active items" />
        <StatCard label="Campus" value={seller.campusName ?? "Not set"} small icon={<GridIcon />} note={seller.campusInstitution ?? ""} />
        <StatCard
          label="Trust"
          value={seller.verifiedAt ? "Verified" : "Not verified"}
          small
          icon={<ShieldIcon />}
          note={seller.verifiedAt ? "Student ID checked" : ""}
        />
      </div>

      <div className="toolbar">
        <div className="toolbar-left">
          <h2>Listings from {seller.fullName.split(/\s+/)[0]}</h2>
          <span className="count">
            {total} {total === 1 ? "item" : "items"}
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<TagIcon />}
          title="No active listings"
          description="This seller has nothing for sale right now. Check again later."
          action={
            <Link className="btn" href="/">
              Browse the marketplace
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
              categoryLabel: categoryLabels[row.category as string],
              condition: row.condition as ConditionKey,
              location: row.location,
              sellerName: row.sellerName,
              sellerVerified: !!row.sellerVerifiedAt,
              campusName: row.campusName,
              imageKey: cover.get(row.id) ?? null,
            };
            return <ListingCard key={row.id} listing={card} />;
          })}
        </div>
      )}
    </div>
  );
}
