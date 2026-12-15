import Link from "next/link";
import { and, asc, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { campuses, listings, users } from "@/src/db/schema";
import { bulkReviewListingsAction, removeListingAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { ListingReview } from "@/components/admin/ListingReview";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { TagIcon } from "@/components/icons";
import { categoryLabelFor, formatNaira } from "@/src/lib/format";
import { getCategoryLabels, getManagedCategories } from "@/src/lib/categories";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";
import { statusClass, statusText } from "@/app/admin/_lib/status";
import { parseRiskFlags } from "@/src/lib/moderation";

const LISTING_STATUSES = ["PENDING", "ACTIVE", "PAUSED", "SOLD", "REMOVED", "REJECTED", "EXPIRED"] as const;
const SORTS = ["newest", "price-high", "price-low"] as const;

export async function ListingsSection({ sp }: { sp: SearchParams }) {
  const categoryLabels = await getCategoryLabels();
  const managedCategories = await getManagedCategories();
  const q = getParam(sp, "q");
  const statusRaw = getParam(sp, "status").toUpperCase();
  const filterStatus = (LISTING_STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : "";
  const status = filterStatus || (getParam(sp, "q") || getParam(sp, "category") || getParam(sp, "sort") ? "" : "PENDING");
  const categoryRaw = getParam(sp, "category").toUpperCase();
  const category = managedCategories.some((c) => c.key === categoryRaw) ? categoryRaw : "";
  const sortRaw = getParam(sp, "sort");
  const sort = (SORTS as readonly string[]).includes(sortRaw) ? sortRaw : "newest";
  const page = getPage(sp);

  const campusRaw = getParam(sp, "campus");
  const campusRows = await db.select({ id: campuses.id, name: campuses.name }).from(campuses).orderBy(campuses.name);
  const campus = campusRows.some((c) => c.id === campusRaw) ? campusRaw : "";
  const conditions: SQL[] = [];
  if (status) conditions.push(eq(listings.status, status as (typeof LISTING_STATUSES)[number]));
  if (category) conditions.push(eq(listings.category, category));
  if (campus) conditions.push(eq(listings.campusId, campus));
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(ilike(listings.title, like), ilike(users.fullName, like), ilike(listings.location, like));
    if (search) conditions.push(search);
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ value: count() })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.sellerId))
    .where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const order =
    sort === "price-high"
      ? desc(listings.priceKobo)
      : sort === "price-low"
        ? asc(listings.priceKobo)
        : desc(listings.createdAt);

  const rows = await db
    .select({
      id: listings.id,
      title: listings.title,
      priceKobo: listings.priceKobo,
      category: listings.category,
      status: listings.status,
      createdAt: listings.createdAt,
      riskFlags: listings.riskFlags,
      seller: users.fullName,
      sellerEmail: users.email,
      campusName: campuses.name,
    })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.sellerId))
    .leftJoin(campuses, eq(campuses.id, listings.campusId))
    .where(where)
    .orderBy(order)
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const filters = { q, status, category, campus, sort: sort === "newest" ? "" : sort };

  return (
    <>
      <AdminToolbar
        tab="listings"
        q={q}
        placeholder="Search title, seller, or location"
        selects={[
          {
            name: "status",
            label: "Status",
            value: status,
            options: [
              { value: "", label: "Any status" },
              { value: "PENDING", label: "Waiting for review" },
              { value: "ACTIVE", label: "Active" },
              { value: "PAUSED", label: "Paused" },
              { value: "SOLD", label: "Sold" },
              { value: "REMOVED", label: "Removed" },
              { value: "REJECTED", label: "Rejected" },
              { value: "EXPIRED", label: "Expired" },
            ],
          },
          {
            name: "category",
            label: "Category",
            value: category,
            options: [
              { value: "", label: "Any category" },
              ...managedCategories.map((c) => ({ value: c.key, label: c.label })),
            ],
          },
          {
            name: "campus",
            label: "University",
            value: campus,
            options: [
              { value: "", label: "Any university" },
              ...campusRows.map((c) => ({ value: c.id, label: c.name })),
            ],
          },
          {
            name: "sort",
            label: "Sort",
            value: sort,
            options: [
              { value: "newest", label: "Newest first" },
              { value: "price-high", label: "Price: high to low" },
              { value: "price-low", label: "Price: low to high" },
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      {rows.some((r) => r.status === "PENDING") && (
        <ActionForm formId="bulk-listings-form" action={bulkReviewListingsAction} label="Apply to selected" variant="primary" align="start" confirm={{ title: "Apply this decision to the selected listings?", body: "Only listings still waiting for review will change. Sellers are told, and the decision goes into the audit log.", confirmLabel: "Apply decision" }}>
          <select name="decision" defaultValue="APPROVED" aria-label="Bulk decision">
            <option value="APPROVED">Approve selected</option>
            <option value="REJECTED">Reject selected</option>
          </select>
          <input name="note" placeholder="Note for a bulk reject (10+ characters)" maxLength={500} aria-label="Bulk note" style={{ minWidth: 240 }} />
          <span className="hint">Tick listings below, then apply.</span>
        </ActionForm>
      )}

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<TagIcon size={20} />}
            title={q || status || category ? "No listings match these filters" : "No listings yet"}
            description={
              q || status || category
                ? "Change the filters to see more listings."
                : "Listings appear here as soon as sellers post them."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Listing</th>
                  <th>Seller</th>
                  <th className="num">Price</th>
                  <th>Status</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Select">
                      {row.status === "PENDING" ? (
                        <input type="checkbox" name="ids" value={row.id} form="bulk-listings-form" aria-label={`Select ${row.title}`} />
                      ) : (
                        <span aria-hidden="true">—</span>
                      )}
                    </td>
                    <td data-label="Listing">
                      <div className="cell-main">
                        <Link href={`/listing/${row.id}`} target="_blank" rel="noreferrer">
                          <b>{row.title}</b>
                        </Link>
                        <small><Link href={`/listing/${row.id}`} target="_blank" rel="noreferrer">Preview as buyer →</Link></small>
                        <small className="wrap-text">
                          {categoryLabelFor(row.category, categoryLabels)}
                          {row.campusName ? ` · ${row.campusName}` : ""} ·{" "}
                          {row.createdAt.toLocaleDateString("en-NG")}
                        </small>
                        {parseRiskFlags(row.riskFlags).length > 0 && (
                          <small className="wrap-text">
                            <span className="badge warn">
                              Scam phrases: {parseRiskFlags(row.riskFlags).join(", ")}
                            </span>
                          </small>
                        )}
                      </div>
                    </td>
                    <td data-label="Seller">
                      <div className="cell-main">
                        <span>{row.seller}</span>
                        <small className="wrap-text">{row.sellerEmail}</small>
                      </div>
                    </td>
                    <td data-label="Price" className="num">
                      {formatNaira(row.priceKobo)}
                    </td>
                    <td data-label="Status">
                      <span className={statusClass(row.status)}>{statusText(row.status)}</span>
                    </td>
                    <td data-label="Action" className="actions">
                      {row.status === "PENDING" ? (<ListingReview id={row.id} title={row.title} />) : row.status !== "REMOVED" ? (
                        <ActionForm
                          action={removeListingAction}
                          fields={{ id: row.id }}
                          label="Remove"
                          confirm={{
                            title: "Remove this listing?",
                            body: `“${row.title}” by ${row.seller} stops showing on the marketplace. The seller is told, and the action is written to the audit log.`,
                            confirmLabel: "Remove listing",
                          }}
                        />
                      ) : (
                        <small>Already removed</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="listings" filters={filters} page={current} total={total} label="Listings" />
    </>
  );
}
