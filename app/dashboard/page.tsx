import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, asc, count, desc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, conversations, favorites, listingImages, listings, listingViews, messages, notifications, orders, savedSearches, studentVerifications, userSearches } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { VerificationForm } from "@/components/VerificationForm";
import { ApplyToSellForm } from "@/components/ProfileForms";
import { setListingStatusAction } from "@/app/actions/listings";
import { EmptyState, Panel, StatCard } from "@/components/ui";
import {
  AlertIcon,
  EditIcon,
  CheckIcon,
  EyeIcon,
  FileIcon,
  GridIcon,
  HeartIcon,
  MessageIcon,
  PauseIcon,
  PhotoIcon,
  PlayIcon,
  PlusIcon,
  ShieldIcon,
  TagIcon,
  TrashIcon,
} from "@/components/icons";
import { formatNaira, categoryLabelFor } from "@/src/lib/format";
import { getCategoryLabels } from "@/src/lib/categories";
import { deleteSavedSearchAction } from "@/app/actions/saved-searches";
import { verificationDaysLeft, verificationIsCurrent } from "@/src/lib/verification";

export const metadata: Metadata = { title: "My account" };

const VERIFICATION_LABEL = {
  PENDING: { text: "In review", tone: "warn" },
  APPROVED: { text: "Approved", tone: "good" },
  REJECTED: { text: "Rejected", tone: "bad" },
} as const;

const LISTING_STATUS: Record<string, { text: string; className: string }> = {
  PENDING: { text: "Waiting for review", className: "status warn" },
  ACTIVE: { text: "Live", className: "status live" },
  PAUSED: { text: "Paused", className: "status warn" },
  SOLD: { text: "Sold", className: "status" },
  REMOVED: { text: "Removed", className: "status bad" },
  REJECTED: { text: "Needs changes", className: "status bad" },
  EXPIRED: { text: "Expired", className: "status warn" },
};

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  // An admin account has no buyer or seller dashboard.
  if (user.role === "ADMIN") redirect("/admin");

  const [campusRows, myListings, verifications, notes] = await Promise.all([
    user.campusId
      ? db.select().from(campuses).where(eq(campuses.id, user.campusId)).limit(1)
      : Promise.resolve([]),
    db.select().from(listings).where(eq(listings.sellerId, user.id)).orderBy(desc(listings.createdAt)),
    db
      .select()
      .from(studentVerifications)
      .where(eq(studentVerifications.userId, user.id))
      .orderBy(desc(studentVerifications.submittedAt))
      .limit(3),
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt))
      .limit(5),
  ]);

  const campus = campusRows[0];
  const listingIds = myListings.map((listing) => listing.id);
  const images = listingIds.length
    ? await db
        .select({ listingId: listingImages.listingId, objectKey: listingImages.objectKey })
        .from(listingImages)
        .where(inArray(listingImages.listingId, listingIds))
        .orderBy(asc(listingImages.position))
    : [];
  const coverImage = new Map<string, string>();
  for (const image of images) {
    if (!coverImage.has(image.listingId)) coverImage.set(image.listingId, image.objectKey);
  }

  const categoryLabels = await getCategoryLabels();
  const myListingIds = myListings.map((l) => l.id);
  const [saveRows, messageCountRows] = await Promise.all([
    myListingIds.length
      ? db.select({ listingId: favorites.listingId }).from(favorites).where(inArray(favorites.listingId, myListingIds))
      : Promise.resolve([] as { listingId: string }[]),
    myListingIds.length
      ? db.select({ conversationId: conversations.id, listingId: conversations.listingId }).from(conversations).where(inArray(conversations.listingId, myListingIds))
      : Promise.resolve([] as { conversationId: string; listingId: string | null }[]),
  ]);
  const savedCount = saveRows.length;
  const savesByListing = new Map<string, number>();
  for (const row of saveRows) savesByListing.set(row.listingId, (savesByListing.get(row.listingId) ?? 0) + 1);
  const chatsByListing = new Map<string, number>();
  for (const row of messageCountRows) {
    if (row.listingId) chatsByListing.set(row.listingId, (chatsByListing.get(row.listingId) ?? 0) + 1);
  }
  const conversationIds = [...new Set(messageCountRows.map((r) => r.conversationId))];
  const messageRows = conversationIds.length
    ? await db.select({ id: messages.id }).from(messages).where(inArray(messages.conversationId, conversationIds))
    : [];
  const leadsCount = conversationIds.length;
  const { sellerWarnings } = await import("@/src/db/schema");
  const warningRows = await db.select({ id: sellerWarnings.id }).from(sellerWarnings).where(eq(sellerWarnings.userId, user.id));
  const warningCount = warningRows.length;
  // Buyer activity: real views, searches, saved items and chats. No fake
  // numbers. Purchases show only when order rows exist for this buyer.
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const buyerConversations = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.buyerId, user.id));
  const buyerConversationIds = buyerConversations.map((row) => row.id);
  const buyerMessageRows = buyerConversationIds.length
    ? await db.select({ id: messages.id }).from(messages).where(inArray(messages.conversationId, buyerConversationIds))
    : [];
  const mySavedCountRows = await db
    .select({ total: count() })
    .from(favorites)
    .where(eq(favorites.userId, user.id));
  const mySavedTotal = Number(mySavedCountRows[0]?.total ?? 0);
  const mySavedRows = await db
    .select({ listingId: favorites.listingId, createdAt: favorites.createdAt })
    .from(favorites)
    .where(eq(favorites.userId, user.id))
    .orderBy(desc(favorites.createdAt))
    .limit(6);
  const mySavedIds = mySavedRows.map((row) => row.listingId);
  const mySavedListings = mySavedIds.length
    ? await db
        .select({ id: listings.id, title: listings.title, priceKobo: listings.priceKobo, category: listings.category, status: listings.status })
        .from(listings)
        .where(inArray(listings.id, mySavedIds))
    : [];
  const mySavedById = new Map(mySavedListings.map((item) => [item.id, item]));
  const recentViews = await db
    .select({
      listingId: listingViews.listingId,
      viewedAt: listingViews.viewedAt,
      title: listings.title,
      priceKobo: listings.priceKobo,
      category: listings.category,
      status: listings.status,
    })
    .from(listingViews)
    .innerJoin(listings, eq(listings.id, listingViews.listingId))
    .where(eq(listingViews.userId, user.id))
    .orderBy(desc(listingViews.viewedAt))
    .limit(6);
  const recentSearches = await db
    .select({ query: userSearches.query, createdAt: userSearches.createdAt })
    .from(userSearches)
    .where(eq(userSearches.userId, user.id))
    .orderBy(desc(userSearches.createdAt))
    .limit(6);
  const mySavedSearches = await db
    .select()
    .from(savedSearches)
    .where(eq(savedSearches.userId, user.id))
    .orderBy(desc(savedSearches.createdAt))
    .limit(20);
  const viewCategoryRows = await db
    .select({ category: listings.category, total: count() })
    .from(listingViews)
    .innerJoin(listings, eq(listings.id, listingViews.listingId))
    .where(eq(listingViews.userId, user.id))
    .groupBy(listings.category)
    .orderBy(desc(count()))
    .limit(4);
  const monthViewRows = await db
    .select({ total: count() })
    .from(listingViews)
    .where(and(eq(listingViews.userId, user.id), gte(listingViews.viewedAt, monthAgo)));
  const monthViews = Number(monthViewRows[0]?.total ?? 0);
  const myOrders = await db
    .select({ id: orders.id, titleSnapshot: orders.titleSnapshot, amountKobo: orders.amountKobo, status: orders.status, createdAt: orders.createdAt })
    .from(orders)
    .where(eq(orders.buyerId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(6);
  const totalSpentKobo = myOrders.reduce((sum, order) => sum + order.amountKobo, 0);
  const views = myListings.reduce((total, listing) => total + listing.viewCount, 0);
  const activeCount = myListings.filter((listing) => listing.status === "ACTIVE").length;
  const latest = verifications[0];
  const canSell = user.role === "SELLER" || user.role === "BOTH";
  const verifiedNow = verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt);
  const verificationExpired = !!user.studentVerifiedAt && !verifiedNow;
  const daysLeft = verificationDaysLeft(user.studentVerifiedAt, user.studentVerificationExpiresAt);
  const chatRate = views > 0 ? `${Math.round((leadsCount / views) * 1000) / 10}%` : "—";
  const verificationState = verifiedNow
    ? { text: "Verified", tone: "good" as const }
    : verificationExpired
      ? { text: "Check ended", tone: "warn" as const }
      : latest
        ? { text: VERIFICATION_LABEL[latest.status].text, tone: VERIFICATION_LABEL[latest.status].tone }
        : { text: "Not started", tone: "neutral" as const };

  function savedSearchHref(search: (typeof mySavedSearches)[number]): string {
    const params = new URLSearchParams();
    if (search.query) params.set("q", search.query);
    if (search.category) params.set("category", search.category);
    if (search.condition) params.set("condition", search.condition);
    if (search.campusSlug) params.set("campus", search.campusSlug);
    if (search.minKobo !== null) params.set("min", String(search.minKobo / 100));
    if (search.maxKobo !== null) params.set("max", String(search.maxKobo / 100));
    if (search.verifiedOnly) params.set("verified", "1");
    const query = params.toString();
    return query ? `/?${query}` : "/";
  }

  function savedSearchLabel(search: (typeof mySavedSearches)[number]): string {
    const parts: string[] = [];
    if (search.query) parts.push(`“${search.query}”`);
    if (search.category) parts.push(categoryLabelFor(search.category, categoryLabels));
    if (search.condition) parts.push(search.condition.replace(/_/g, " ").toLowerCase());
    if (search.campusSlug) parts.push(search.campusSlug.toUpperCase());
    if (search.verifiedOnly) parts.push("verified sellers");
    if (search.minKobo !== null || search.maxKobo !== null) {
      const min = search.minKobo !== null ? formatNaira(search.minKobo) : "any";
      const max = search.maxKobo !== null ? formatNaira(search.maxKobo) : "any";
      parts.push(`${min} to ${max}`);
    }
    return parts.length ? parts.join(" · ") : "All listings";
  }

  return (
    <div>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/">Marketplace</Link>
        <span aria-hidden="true">/</span>
        <span>My account</span>
      </nav>

      <div className="account-head">
        {user.avatarKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="profile-avatar profile-photo" src={`/api/files/${user.avatarKey}`} alt="" />
        ) : (
          <span className="profile-avatar">{user.fullName.trim().slice(0, 1).toUpperCase()}</span>
        )}
        <div>
          <h1>{user.fullName}</h1>
          <div className="account-meta">
            <span>{user.email}</span>
            {campus && (
              <>
                <span className="sep">·</span>
                <span>{campus.name}</span>
              </>
            )}
            <span className="sep">·</span>
            <span className={`badge ${verificationState.tone}`}>
              {verifiedNow && <CheckIcon />}
              {verificationState.text}
            </span>
          </div>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/messages">
            Messages
          </Link>
          <Link className="btn" href="/saved">
            Saved
          </Link>
          <Link className="btn" href="/account/settings">
            Settings
          </Link>
          {user.role === "BUYER" ? (
            <Link className="primary" href="#verification">
              <PlusIcon />
              Apply to sell
            </Link>
          ) : canSell && verifiedNow ? (
            <Link className="primary" href="/sell">
              <PlusIcon />
              Post a listing
            </Link>
          ) : canSell ? (
            <Link className="btn" href="#verification">
              <ShieldIcon />
              Verify Student ID
            </Link>
          ) : null}
        </div>
      </div>

      {/* The four numbers that matter stay on screen. The rest sit behind
          one tap on a phone, so the dashboard does not open with a wall of
          cards. On a desktop every card is visible. */}
      <input
        type="checkbox"
        id="moreNumbers"
        className="more-numbers-toggle"
        aria-label="Show all account numbers"
      />
      <div className="statgrid">
        <StatCard label="Saved items" value={mySavedTotal} icon={<HeartIcon />} note="Items you saved to buy later" />
        <StatCard label="Seller chats" value={buyerConversations.length} icon={<MessageIcon />} note={`${buyerMessageRows.length} messages you sent and received`} />
        {canSell ? (
          <StatCard label="Live listings" value={activeCount} icon={<TagIcon />} note="Visible in the marketplace" />
        ) : (
          <StatCard label="Purchases" value={myOrders.length + (myOrders.length >= 6 ? "+" : "")} icon={<TagIcon />} note={myOrders.length ? `Spent ${formatNaira(totalSpentKobo)} so far` : "No purchases yet"} />
        )}
        <StatCard
          label="Student ID"
          value={verificationState.text}
          small
          icon={<ShieldIcon />}
          note={verifiedNow ? "You can sell on campus" : verificationExpired ? "Send your Student ID again" : canSell ? "Needed before you sell" : "Needed only to sell"}
        />
      </div>
      <div className="statgrid statgrid-extra">
        <StatCard label="Items viewed" value={recentViews.length} icon={<EyeIcon />} note="Last 6 items you opened" />
        <StatCard label="Views this month" value={monthViews} icon={<EyeIcon />} note="Listings you opened in 30 days" />
        {canSell && (
          <>
            <StatCard label="Purchases" value={myOrders.length + (myOrders.length >= 6 ? "+" : "")} icon={<TagIcon />} note={myOrders.length ? `Spent ${formatNaira(totalSpentKobo)} so far` : "No purchases yet"} />
            <StatCard label="Total listings" value={myListings.length} icon={<GridIcon />} note="All time" />
            <StatCard label="Listing views" value={views.toLocaleString("en-NG")} icon={<EyeIcon />} note="Across your listings" />
            <StatCard label="Saved by buyers" value={savedCount} icon={<EyeIcon />} note="People who saved your items" />
            <StatCard label="Buyer chats" value={leadsCount} icon={<EyeIcon />} note={`${messageRows.length} messages in total`} />
            <StatCard
              label="Warnings"
              value={warningCount}
              small
              icon={<AlertIcon />}
              note={warningCount === 0 ? "No warnings yet" : "See your shop page for details"}
            />
          </>
        )}
      </div>
      <label className="peek-label" htmlFor="moreNumbers">
        <span className="peek-show">Show all account numbers</span>
        <span className="peek-hide">Show fewer numbers</span>
      </label>

      <Panel
        title="Your activity as a buyer"
        description="Items you viewed, searches you made and items you saved. This grows as you use the marketplace."
      >
        <div className="stats-inline">
          <span><b>{recentSearches.length}</b> recent searches</span>
          <span><b>{monthViews}</b> views in the last 30 days</span>
        </div>
        {recentViews.length === 0 && recentSearches.length === 0 && mySavedRows.length === 0 ? (
          <p className="sub" style={{ margin: 0 }}>
            Nothing yet. Search the marketplace, open a listing, or save an item and it will show here.
          </p>
        ) : (
          <div className="activity-grid">
            <div>
              <h3>Recently viewed</h3>
              {recentViews.length === 0 ? (
                <p className="sub">No views yet.</p>
              ) : (
                <ul className="plainlist">
                  {recentViews.map((view) => (
                    <li key={view.listingId}>
                      <Link href={`/listing/${view.listingId}`}>{view.title}</Link>{" "}
                      <span className="sep">·</span> {formatNaira(view.priceKobo)}{" "}
                      <span className="sep">·</span> {view.viewedAt.toLocaleDateString("en-NG")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>Recent searches</h3>
              {recentSearches.length === 0 ? (
                <p className="sub">No searches yet.</p>
              ) : (
                <ul className="plainlist">
                  {recentSearches.map((search, index) => (
                    <li key={`${search.query}-${index}`}>
                      <Link href={`/?q=${encodeURIComponent(search.query)}`}>{search.query}</Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>Saved items</h3>
              {mySavedRows.length === 0 ? (
                <p className="sub">No saved items yet.</p>
              ) : (
                <ul className="plainlist">
                  {mySavedRows.map((saved) => {
                    const item = mySavedById.get(saved.listingId);
                    if (!item) return null;
                    return (
                      <li key={saved.listingId}>
                        <Link href={`/listing/${saved.listingId}`}>{item.title}</Link>{" "}
                        <span className="sep">·</span> {formatNaira(item.priceKobo)}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div>
              <h3>Saved searches</h3>
              {mySavedSearches.length === 0 ? (
                <p className="sub">No saved searches yet. Search the marketplace, then press “Save this search”.</p>
              ) : (
                <ul className="plainlist">
                  {mySavedSearches.map((search) => (
                    <li key={search.id}>
                      <Link href={savedSearchHref(search)}>{savedSearchLabel(search)}</Link>{" "}
                      <form action={deleteSavedSearchAction} style={{ display: "inline" }}>
                        <input type="hidden" name="id" value={search.id} />
                        <button className="btn small" type="submit">
                          Remove
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>Categories you view most</h3>
              {viewCategoryRows.length === 0 ? (
                <p className="sub">No views yet.</p>
              ) : (
                <ul className="plainlist">
                  {viewCategoryRows.map((row) => (
                    <li key={row.category}>
                      <Link href={`/?category=${row.category}`}>
                        {categoryLabelFor(row.category, categoryLabels)}
                      </Link>{" "}
                      <span className="sep">·</span> {Number(row.total)} views
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>Purchases</h3>
              {myOrders.length === 0 ? (
                <p className="sub">No purchases recorded. Kampivo has no online payment yet, so sales are agreed in person and do not appear here.</p>
              ) : (
                <ul className="plainlist">
                  {myOrders.map((order) => (
                    <li key={order.id}>
                      {order.titleSnapshot} <span className="sep">·</span> {formatNaira(order.amountKobo)}{" "}
                      <span className="sep">·</span> {order.status.replace(/_/g, " ")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Panel>

      {canSell && (
        <Panel
          title="Seller analytics"
          description="Real numbers from your own listings. The chat rate shows how many views turned into a conversation."
        >
          <div className="stats-inline">
            <span><b>{views.toLocaleString("en-NG")}</b> total views</span>
            <span><b>{savedCount}</b> saves by buyers</span>
            <span><b>{leadsCount}</b> buyer chats</span>
            <span><b>{chatRate}</b> of views led to a chat</span>
          </div>
          {myListings.length === 0 ? (
            <p className="sub">Post a listing to see its numbers here.</p>
          ) : (
            <div className="table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Listing</th>
                    <th>Status</th>
                    <th>Views</th>
                    <th>Saves</th>
                    <th>Chats</th>
                  </tr>
                </thead>
                <tbody>
                  {myListings.map((listing) => (
                    <tr key={listing.id}>
                      <td data-label="Listing">
                        <Link href={`/listing/${listing.id}`}>{listing.title}</Link>
                      </td>
                      <td data-label="Status">{(LISTING_STATUS[listing.status] ?? LISTING_STATUS.ACTIVE).text}</td>
                      <td data-label="Views">{listing.viewCount.toLocaleString("en-NG")}</td>
                      <td data-label="Saves">{savesByListing.get(listing.id) ?? 0}</td>
                      <td data-label="Chats">{chatsByListing.get(listing.id) ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      <div className="dash-grid">
        <div>
          {canSell ? (
          <Panel
            title="My listings"
            description="Pause a listing when an item is no longer available."
            flush={myListings.length === 0}
          >
            {myListings.length === 0 ? (
              <EmptyState
                icon={<TagIcon />}
                title="No listings yet"
                description="Post your first item and reach students on your campus."
                action={
                  <Link className="primary" href="/sell">
                    Post a listing
                  </Link>
                }
              />
            ) : (
              <div className="rows">
                {myListings.map((listing) => {
                  const status = LISTING_STATUS[listing.status] ?? LISTING_STATUS.ACTIVE;
                  const cover = coverImage.get(listing.id);
                  return (
                    <div className="rowitem" key={listing.id}>
                      {cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="rowthumb" src={`/api/files/${cover}`} alt="" loading="lazy" />
                      ) : (
                        <span className="rowthumb" aria-hidden="true">
                          <PhotoIcon />
                        </span>
                      )}
                      <div className="rowmain">
                        <Link href={`/listing/${listing.id}`}>
                          <b>{listing.title}</b>
                        </Link>
                        <div className="rowmeta">
                          <span className={status.className}>{status.text}</span>
                          <span className="sep">·</span>
                          <span>{categoryLabelFor(listing.category, categoryLabels)}</span>
                          <span className="sep">·</span>
                          <span>{listing.viewCount.toLocaleString("en-NG")} views</span>
                        </div>
                        {listing.expiresAt && (listing.status === "ACTIVE" || listing.status === "PAUSED" || listing.status === "EXPIRED") && (
                          <div className="rowmeta" style={{ marginTop: 4 }}>
                            <span>{listing.status === "EXPIRED" ? "Ended" : "Until"} {listing.expiresAt.toLocaleDateString("en-NG")}</span>
                            <span className="sep">·</span>
                            <span>{listing.quantity} available</span>
                          </div>
                        )}
                        {listing.status === "REJECTED" && listing.rejectionNote && (
                          <div className="rowmeta" style={{ marginTop: 4 }}>
                            <span>Fix: {listing.rejectionNote}</span>
                          </div>
                        )}
                      </div>
                      <div className="rowprice">{formatNaira(listing.priceKobo)}</div>
                      <div className="row-actions">
                        <Link className="btn small" href={`/listing/${listing.id}`} data-redundant="true">
                          View
                        </Link>
                        {listing.status !== "REMOVED" && listing.status !== "SOLD" && (
                          <Link className="btn small" href={`/listing/${listing.id}/edit`}>
                            <EditIcon />
                            Edit
                          </Link>
                        )}
                        {(listing.status === "ACTIVE" || listing.status === "PAUSED" || listing.status === "EXPIRED") && (
                          <form action={setListingStatusAction}>
                            <input type="hidden" name="id" value={listing.id} />
                            <input
                              type="hidden"
                              name="status"
                              value={listing.status === "ACTIVE" ? "PAUSED" : "PENDING"}
                            />
                            <button className="btn small" type="submit">
                              {listing.status === "ACTIVE" ? (
                                <>
                                  <PauseIcon />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <PlayIcon />
                                  Send for review
                                </>
                              )}
                            </button>
                          </form>
                        )}
                        {(listing.status === "ACTIVE" || listing.status === "PAUSED") && (
                          <form action={setListingStatusAction}>
                            <input type="hidden" name="id" value={listing.id} />
                            <input type="hidden" name="status" value="SOLD" />
                            <button className="btn small" type="submit">
                              <CheckIcon />
                              Mark sold
                            </button>
                          </form>
                        )}
                        {listing.status !== "REMOVED" && (
                          <form action={setListingStatusAction}>
                            <input type="hidden" name="id" value={listing.id} />
                            <input type="hidden" name="status" value="REMOVED" />
                            <button className="btn small danger" type="submit">
                              <TrashIcon />
                              Remove
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
          ) : (
            <Panel title="Selling" description="You are set to buy only right now.">
              <p className="sub" style={{ margin: 0 }}>
                Apply to sell from the Student ID panel on this page. You keep every saved item, chat
                and search when you change. After your Student ID is approved you can post listings,
                pause them, mark them sold and see seller stats here.
              </p>
              <div style={{ marginTop: 14 }}>
                <Link className="primary" href="#verification">
                  <ShieldIcon />
                  Apply to sell
                </Link>
              </div>
            </Panel>
          )}
        </div>

        <div className="dash-rail">
          <Panel title="Student ID verification" id="verification">
            {verifiedNow ? (
              <div className="verification-status">
                <span className="dot" />
                <div>
                  <b>Approved</b>
                  <p>
                    Verified on {user.studentVerifiedAt?.toLocaleDateString("en-NG")}. Your ID stays
                    private. Only admins can see it.
                    {user.studentVerificationExpiresAt
                      ? ` Valid until ${user.studentVerificationExpiresAt.toLocaleDateString("en-NG")}.`
                      : ""}
                    {daysLeft !== null && daysLeft <= 30
                      ? " Your yearly re-check is due soon. Send a current Student ID to avoid a pause."
                      : ""}
                  </p>
                </div>
              </div>
            ) : verificationExpired && latest?.status !== "PENDING" ? (
              <>
                <div className="verification-status rejected">
                  <span className="dot" />
                  <div>
                    <b>Yearly check ended</b>
                    <p>
                      Your Student ID check has expired. Send a current Student ID again to keep
                      selling. Your listings and messages stay the same.
                    </p>
                  </div>
                </div>
                {canSell && (
                  <div style={{ marginTop: 16 }}>
                    <VerificationForm institution={campus?.institution ?? ""} embedded />
                  </div>
                )}
              </>
            ) : latest?.status === "PENDING" ? (
              <div className="verification-status pending">
                <span className="dot" />
                <div>
                  <b>In review</b>
                  <p>
                    Sent on {latest.submittedAt.toLocaleDateString("en-NG")}. You cannot publish new
                    listings until it is approved.
                  </p>
                  <Link
                    className="doc-link"
                    style={{ marginTop: 10 }}
                    href={`/api/files/${latest.documentKey}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <FileIcon />
                    Open the file you sent
                  </Link>
                </div>
              </div>
            ) : latest?.status === "REJECTED" ? (
              <>
                <div className="verification-status rejected">
                  <span className="dot" />
                  <div>
                    <b>Not approved</b>
                    <p>{latest.reviewNote || "Upload a clearer photo and send it again."}</p>
                  </div>
                </div>
                {canSell && (
                  <div style={{ marginTop: 16 }}>
                    <VerificationForm institution={campus?.institution ?? ""} embedded />
                  </div>
                )}
              </>
            ) : canSell ? (
              <VerificationForm institution={campus?.institution ?? ""} embedded />
            ) : (
              <div>
                <p className="sub" style={{ marginTop: 0 }}>
                  Your account is set to buy only. Apply to sell to add selling rights. Your saved
                  items, chats and history stay the same. After you apply, send your Student ID here.
                </p>
                <ApplyToSellForm />
              </div>
            )}
          </Panel>

          <Panel
            title="Notifications"
            id="notifications"
            action={
              notes.length > 0 ? (
                <Link className="btn small" href="/notifications">
                  See all
                </Link>
              ) : undefined
            }
          >
            {notes.length === 0 ? (
              <div className="inline" style={{ gap: 8, color: "var(--muted)", fontSize: 12.5 }}>
                <AlertIcon size={15} />
                <span>No notifications yet.</span>
              </div>
            ) : (
              <div className="notelist">
                {notes.map((note) => (
                  <div className="note" key={note.id}>
                    <span className="note-dot" />
                    <div>
                      <b>{note.title}</b>
                      <p>{note.body}</p>
                      <time dateTime={note.createdAt.toISOString()}>
                        {note.createdAt.toLocaleDateString("en-NG")}
                      </time>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
