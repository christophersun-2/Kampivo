import Link from "next/link";
import type { Metadata } from "next";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { unstable_cache } from "next/cache";
import { db } from "@/src/lib/db";
import { campuses, listingImages, listings, users, userSearches } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { ListingCard, type CardListing } from "@/components/ListingCard";
import { SortSelect } from "@/components/SortSelect";
import { WelcomeIntro } from "@/components/WelcomeIntro";
import { EmptyState } from "@/components/ui";
import {
  CloseIcon,
  FilterIcon,
  PhoneIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  StoreIcon,
} from "@/components/icons";
import { getManagedCategories, getCategoryLabels } from "@/src/lib/categories";
import { newId } from "@/src/lib/crypto";
import { CACHE_SECONDS, CACHE_TAGS } from "@/src/lib/cache";
import { SaveSearchForm } from "@/components/SaveSearchForm";
import { verificationIsCurrent } from "@/src/lib/verification";
import {
  categoryLabelFor,
  CONDITION_LABELS,
  escapeLike,
  isCategory,
  isCondition,
  type ConditionKey,
} from "@/src/lib/format";

export const metadata: Metadata = { title: "Marketplace" };

const PAGE_SIZE = 24;

/**
 * Counts per category for the filter chips. They change only when a listing
 * goes live, sells or expires, so the result is kept for a minute and dropped
 * at once by a listing or admin action that changes the counts.
 */
const getListingCounts = unstable_cache(
  async (campusId: string | null) => {
    const rows = await db
      .select({ category: listings.category, total: count() })
      .from(listings)
      .where(
        and(
          eq(listings.status, "ACTIVE"),
          or(isNull(listings.expiresAt), gt(listings.expiresAt, new Date()))!,
          ...(campusId ? [eq(listings.campusId, campusId)] : []),
        ),
      )
      .groupBy(listings.category);
    return {
      counts: rows.map((row) => [row.category, Number(row.total)] as [string, number]),
      total: rows.reduce((sum, row) => sum + Number(row.total), 0),
    };
  },
  ["listing-category-counts"],
  { tags: [CACHE_TAGS.listingCounts], revalidate: CACHE_SECONDS.listingCounts },
);

type Params = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** Keyset cursor: the sort value and the row id, so deep pages never use OFFSET. */
type Cursor = { k: number; id: string };

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(raw: string): Cursor | null {
  if (!raw || raw.length > 512) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<Cursor>;
    if (value && typeof value.id === "string" && typeof value.k === "number" && Number.isFinite(value.k)) {
      return { k: value.k, id: value.id };
    }
  } catch {
    /* a broken link is treated as the first page */
  }
  return null;
}

/** Read a naira price from the query string and return kobo, or null. */
function priceToKobo(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

export default async function MarketplacePage({ searchParams }: { searchParams: Params }) {
  const sp = await searchParams;
  const q = single(sp.q).trim().slice(0, 80);
  const category = single(sp.category);
  const condition = single(sp.condition);
  const campusSlug = single(sp.campus);
  const min = single(sp.min);
  const max = single(sp.max);
  const sort = single(sp.sort) || "recent";
  const verifiedOnly = single(sp.verified) === "1";
  const afterCursor = decodeCursor(single(sp.after));
  const beforeCursor = decodeCursor(single(sp.before));
  const goingBack = !afterCursor && !!beforeCursor;
  const cursor = afterCursor ?? beforeCursor;

  const user = await getCurrentUser();
  // Record the search for the signed-in buyer, so the account page can
  // show real recent searches. Guests add nothing.
  if (user && q && user.role !== "ADMIN") {
    const searchUser = user;
    after(async () => {
      await db.insert(userSearches).values({ id: newId(), userId: searchUser.id, query: q });
    });
  }
  const managedCategories = await getManagedCategories();
  const categoryLabels = await getCategoryLabels();

  const campusRows = await db
    .select()
    .from(campuses)
    .where(eq(campuses.isActive, true))
    .orderBy(asc(campuses.name));

  const selectedCampus = campusRows.find((campus) => campus.slug === campusSlug);

  const where: SQL[] = [
    eq(listings.status, "ACTIVE"),
    or(isNull(listings.expiresAt), gt(listings.expiresAt, new Date()))!,
  ];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const match = or(ilike(listings.title, like), ilike(listings.description, like));
    if (match) where.push(match);
  }
  const knownCategory = managedCategories.some((c) => c.key === category) ? category : "";
  if (knownCategory) where.push(eq(listings.category, knownCategory));
  if (isCondition(condition)) where.push(eq(listings.condition, condition));
  if (selectedCampus) where.push(eq(listings.campusId, selectedCampus.id));
  if (verifiedOnly) {
    // A seller whose yearly Student ID check has ended is not verified.
    where.push(
      sql`${users.studentVerifiedAt} is not null and (${users.studentVerificationExpiresAt} is null or ${users.studentVerificationExpiresAt} > now())`,
    );
  }

  const minKobo = priceToKobo(min);
  const maxKobo = priceToKobo(max);
  if (minKobo !== null) where.push(gte(listings.priceKobo, minKobo));
  if (maxKobo !== null) where.push(lte(listings.priceKobo, maxKobo));

  const orderBy =
    sort === "low"
      ? goingBack
        ? [desc(listings.priceKobo), desc(listings.id)]
        : [asc(listings.priceKobo), asc(listings.id)]
      : sort === "high"
        ? goingBack
          ? [asc(listings.priceKobo), asc(listings.id)]
          : [desc(listings.priceKobo), desc(listings.id)]
        : goingBack
          ? [asc(listings.createdAt), asc(listings.id)]
          : [desc(listings.createdAt), desc(listings.id)];

  // Keyset condition: only rows after (or before) the cursor are read.
  let cursorCondition: SQL | null = null;
  if (cursor) {
    if (sort === "low") {
      cursorCondition = goingBack
        ? sql`(${listings.priceKobo}, ${listings.id}) < (${cursor.k}, ${cursor.id})`
        : sql`(${listings.priceKobo}, ${listings.id}) > (${cursor.k}, ${cursor.id})`;
    } else if (sort === "high") {
      cursorCondition = goingBack
        ? sql`(${listings.priceKobo}, ${listings.id}) > (${cursor.k}, ${cursor.id})`
        : sql`(${listings.priceKobo}, ${listings.id}) < (${cursor.k}, ${cursor.id})`;
    } else {
      cursorCondition = goingBack
        ? sql`(${listings.createdAt}, ${listings.id}) > (to_timestamp(${cursor.k / 1000}), ${cursor.id})`
        : sql`(${listings.createdAt}, ${listings.id}) < (to_timestamp(${cursor.k / 1000}), ${cursor.id})`;
    }
  }
  const queryWhere = cursorCondition ? and(...where, cursorCondition) : and(...where);

  const listingCounts = await getListingCounts(selectedCampus?.id ?? null);
  const categoryCounts = new Map(listingCounts.counts);
  const totalListings = listingCounts.total;

  // The count query joins users as well, because the verified filter is on it.
  const totalRows = await db
    .select({ total: count() })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.sellerId))
    .where(and(...where));
  const totalMatches = Number(totalRows[0]?.total ?? 0);

  const fetched = await db
    .select({
      id: listings.id,
      title: listings.title,
      priceKobo: listings.priceKobo,
      category: listings.category,
      condition: listings.condition,
      location: listings.location,
      createdAt: listings.createdAt,
      sellerName: users.fullName,
      sellerVerifiedAt: users.studentVerifiedAt,
      sellerVerificationExpiresAt: users.studentVerificationExpiresAt,
      campusName: campuses.name,
    })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.sellerId))
    .leftJoin(campuses, eq(campuses.id, listings.campusId))
    .where(queryWhere)
    .orderBy(...orderBy)
    .limit(PAGE_SIZE + 1);

  // One extra row tells us if another page exists. When moving back, the
  // query is reversed and the extra oldest row is dropped.
  const hasExtra = fetched.length > PAGE_SIZE;
  const rows = goingBack
    ? fetched.slice(hasExtra ? 1 : 0).reverse()
    : fetched.slice(0, PAGE_SIZE);
  const hasNext = goingBack ? true : hasExtra;
  const hasPrev = goingBack ? hasExtra : !!afterCursor;
  const cursorOf = (row: (typeof rows)[number]): Cursor =>
    sort === "recent"
      ? { k: row.createdAt.getTime(), id: row.id }
      : { k: row.priceKobo, id: row.id };
  const firstCursor = rows.length ? encodeCursor(cursorOf(rows[0])) : null;
  const lastCursor = rows.length ? encodeCursor(cursorOf(rows[rows.length - 1])) : null;

  const ids = rows.map((row) => row.id);
  const images = ids.length
    ? await db
        .select({ listingId: listingImages.listingId, objectKey: listingImages.objectKey })
        .from(listingImages)
        .where(inArray(listingImages.listingId, ids))
        .orderBy(asc(listingImages.position))
    : [];

  const firstImage = new Map<string, string>();
  for (const image of images) {
    if (!firstImage.has(image.listingId)) firstImage.set(image.listingId, image.objectKey);
  }

  const cards: CardListing[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    priceKobo: row.priceKobo,
    category: row.category,
    categoryLabel: categoryLabels[row.category as string],
    condition: row.condition as ConditionKey,
    location: row.location,
    sellerName: row.sellerName,
    sellerVerified: verificationIsCurrent(row.sellerVerifiedAt, row.sellerVerificationExpiresAt),
    campusName: row.campusName,
    imageKey: firstImage.get(row.id) ?? null,
  }));

  const heading = q
    ? `Results for “${q}”`
    : knownCategory
      ? categoryLabelFor(knownCategory, categoryLabels)
      : isCategory(category)
        ? categoryLabelFor(category, categoryLabels)
        : "Recently listed";
  const canSell = !!user && (user.role === "SELLER" || user.role === "BOTH");

  function listHref(next: { after?: string | null; before?: string | null }) {
    const params = new URLSearchParams();
    const entries: [string, string][] = [
      ["q", q],
      ["category", knownCategory || (isCategory(category) ? category : "")],
      ["condition", isCondition(condition) ? condition : ""],
      ["campus", selectedCampus?.slug ?? ""],
      ["min", min],
      ["max", max],
      ["sort", sort === "recent" ? "" : sort],
      ["verified", verifiedOnly ? "1" : ""],
    ];
    for (const [name, value] of entries) if (value) params.set(name, value);
    if (next.after) params.set("after", next.after);
    if (next.before) params.set("before", next.before);
    const query = params.toString();
    return query ? `/?${query}` : "/";
  }

  // Tell a plain empty marketplace apart from a search that found nothing.
  const hasFilters = Boolean(q || knownCategory || isCondition(condition) || selectedCampus || min || max || verifiedOnly);

  const chips = [
    category ? { label: categoryLabelFor(category, categoryLabels), key: "category" } : null,
    isCondition(condition) ? { label: CONDITION_LABELS[condition], key: "condition" } : null,
    selectedCampus ? { label: selectedCampus.name, key: "campus" } : null,
    min ? { label: `From ₦${min}`, key: "min" } : null,
    max ? { label: `Up to ₦${max}`, key: "max" } : null,
    verifiedOnly ? { label: "Verified sellers", key: "verified" } : null,
    q ? { label: `“${q}”`, key: "q" } : null,
  ].filter((chip): chip is { label: string; key: string } => chip !== null);

  function hrefWithout(key: string) {
    const next = new URLSearchParams();
    const entries: [string, string][] = [
      ["q", q],
      ["category", knownCategory || (isCategory(category) ? category : "")],
      ["condition", isCondition(condition) ? condition : ""],
      ["campus", selectedCampus?.slug ?? ""],
      ["min", min],
      ["max", max],
      ["sort", sort],
      ["verified", verifiedOnly ? "1" : ""],
    ];
    for (const [name, value] of entries) {
      if (value && name !== key) next.set(name, value);
    }
    const query = next.toString();
    return query ? `/?${query}` : "/";
  }

  return (
    <div>
      <WelcomeIntro signedIn={!!user} />

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <ShieldIcon size={12} />
            {selectedCampus ? selectedCampus.institution : "Verified campus trading"}
          </span>
          <h1>Buy and sell with students you can trust.</h1>
          <p>
            {selectedCampus
              ? `Textbooks, electronics, furniture and services from students at ${selectedCampus.name}.`
              : "Textbooks, electronics, furniture and services from verified students on your campus."}
          </p>
          <div className="hero-actions">
            <Link className="primary large" href={canSell ? "/sell" : "/account"}>
              <PlusIcon />
              {canSell ? "Post a listing" : "Start selling"}
            </Link>
            <Link className="btn large" href="#listings">
              <SearchIcon />
              Browse listings
            </Link>
          </div>
          <p className="hero-trustline">
            <ShieldIcon size={14} />
            Student IDs are checked before a seller can post.
          </p>
        </div>

        <div className="trustcard">
          <div className="trustrow">
            <ShieldIcon />
            <div>
              <b>Student IDs checked</b>
              <small>Our team reviews every seller&apos;s Student ID before listings go live.</small>
            </div>
          </div>
          <div className="trustrow">
            <StoreIcon />
            <div>
              <b>Campus trading only</b>
              <small>Meet on campus and inspect the item before you pay.</small>
            </div>
          </div>
          <div className="trustrow">
            <PhoneIcon />
            <div>
              <b>Talk to the seller</b>
              <small>Contact details are shared with signed-in students.</small>
            </div>
          </div>
        </div>
      </section>

      <div className="chips" role="navigation" aria-label="Browse by category">
        <Link className={`chip ${!knownCategory && !isCategory(category) ? "active" : ""}`} href={hrefWithout("category")}>
          All listings <span>{totalListings}</span>
        </Link>
        {managedCategories.filter((c) => c.isActive).map(({ key, label }) => {
          const total = categoryCounts.get(key) ?? 0;
          const next = new URLSearchParams();
          if (q) next.set("q", q);
          next.set("category", key);
          if (isCondition(condition)) next.set("condition", condition);
          if (selectedCampus) next.set("campus", selectedCampus.slug);
          if (min) next.set("min", min);
          if (max) next.set("max", max);
          if (sort !== "recent") next.set("sort", sort);
          if (verifiedOnly) next.set("verified", "1");
          return (
            <Link
              key={key}
              className={`chip ${category === key ? "active" : ""}`}
              href={`/?${next.toString()}`}
            >
              {label} <span>{total}</span>
            </Link>
          );
        })}
      </div>

      <div className="toolbar" id="listings">
        <div className="toolbar-left">
          <h2>{heading}</h2>
          <span className="count">
            {totalMatches} {totalMatches === 1 ? "listing" : "listings"}
          </span>
        </div>
        <div className="toolbar-tools">
          <a className="btn small filters-jump" href="#filters">
            <FilterIcon size={13} />
            Filters
          </a>
          <SortSelect value={sort} />
          {user && user.role !== "ADMIN" && (
            <SaveSearchForm
              query={q}
            category={knownCategory || (isCategory(category) ? category : "")}
            condition={isCondition(condition) ? condition : ""}
            campusSlug={selectedCampus?.slug ?? ""}
            min={min}
            max={max}
              verifiedOnly={verifiedOnly}
              hasFilters={hasFilters}
            />
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="active-filters">
          {chips.map((chip) => (
            <Link key={chip.key} className="filter-tag" href={hrefWithout(chip.key)}>
              {chip.label}
              <CloseIcon />
              <span className="sr-only">Remove filter</span>
            </Link>
          ))}
          <Link className="filter-tag" href="/">
            Clear all
          </Link>
        </div>
      )}

      <div className="layout">
        <aside className="filters" id="filters" aria-label="Filter listings">
          <div className="filters-head">
            <h2>
              <FilterIcon size={13} /> Filters
            </h2>
            <Link href="/">Reset</Link>
          </div>

          <form method="get" className="filters-body">
            {q && <input type="hidden" name="q" value={q} />}
            <input type="hidden" name="sort" value={sort} />

            <div className="filter-group">
              <h3>Category</h3>
              <label className="sr-only" htmlFor="fCategory">
                Category
              </label>
              <select className="select" id="fCategory" name="category" defaultValue={category}>
                <option value="">All categories</option>
                {managedCategories.filter((c) => c.isActive).map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <h3>Condition</h3>
              <label className="sr-only" htmlFor="fCondition">
                Condition
              </label>
              <select className="select" id="fCondition" name="condition" defaultValue={condition}>
                <option value="">Any condition</option>
                {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <h3>Campus</h3>
              <label className="sr-only" htmlFor="fCampus">
                Campus
              </label>
              <select className="select" id="fCampus" name="campus" defaultValue={campusSlug}>
                <option value="">All campuses</option>
                {campusRows.map((campus) => (
                  <option key={campus.id} value={campus.slug}>
                    {campus.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <h3>Seller</h3>
              <label className="checkline">
                <input type="checkbox" name="verified" value="1" defaultChecked={verifiedOnly} />
                Student ID verified sellers only
              </label>
            </div>

            <div className="filter-group">
              <h3>Price (₦)</h3>
              <div className="price-row">
                <div>
                  <label className="sr-only" htmlFor="fMin">
                    Minimum price
                  </label>
                  <input
                    className="input"
                    id="fMin"
                    name="min"
                    type="number"
                    min="0"
                    inputMode="numeric"
                    placeholder="Min"
                    defaultValue={min}
                  />
                </div>
                <div>
                  <label className="sr-only" htmlFor="fMax">
                    Maximum price
                  </label>
                  <input
                    className="input"
                    id="fMax"
                    name="max"
                    type="number"
                    min="0"
                    inputMode="numeric"
                    placeholder="Max"
                    defaultValue={max}
                  />
                </div>
              </div>
            </div>

            <div className="filter-actions">
              <button className="primary" type="submit">
                Apply
              </button>
              <Link className="btn" href="/">
                Reset
              </Link>
            </div>
          </form>
        </aside>

        <div>
          {cards.length ? (
            <div className="grid">
              {cards.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
          ) : hasFilters ? (
            <EmptyState
              icon={<FilterIcon />}
              title="No listings match these filters"
              description="Try a different search word, price range or campus. New listings appear here as students post them."
              action={
                <Link className="btn" href="/">
                  Clear all filters
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={<StoreIcon />}
              title="No listings yet"
              description="Nothing is for sale on your campus yet. Post the first item, or come back soon. A Student ID check takes about one working day."
              action={
                <Link className="primary" href={canSell ? "/sell" : "/account"}>
                  {canSell ? "Post the first listing" : "Start selling"}
                </Link>
              }
            />
          )}

          {totalMatches > 0 && (
            <p className="muted" style={{ fontSize: 12, marginTop: 18 }}>
              Showing {cards.length} of {totalMatches} listings.
            </p>
          )}

          {(hasPrev || hasNext) && (
            <nav className="pager" aria-label="Listing pages">
              {hasPrev && firstCursor ? (
                <Link className="btn small" href={listHref({ before: firstCursor })}>
                  Previous
                </Link>
              ) : (
                <span className="btn small disabled">Previous</span>
              )}
              {hasNext && lastCursor ? (
                <Link className="btn small" href={listHref({ after: lastCursor })}>
                  Next
                </Link>
              ) : (
                <span className="btn small disabled">Next</span>
              )}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
