import Link from "next/link";
import { and, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { campuses, listings, sellerWarnings, users } from "@/src/db/schema";
import { updateSellerShopAction, warnSellerAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { StoreIcon } from "@/components/icons";
import { verificationIsCurrent } from "@/src/lib/verification";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";

const SELLER_ROLES = ["SELLER", "BOTH"] as const;

export async function ShopsSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const page = getPage(sp);

  const campusRows = await db.select({ id: campuses.id, name: campuses.name }).from(campuses).orderBy(campuses.name);
  const campusRaw = getParam(sp, "campus");
  const campus = campusRows.some((c) => c.id === campusRaw) ? campusRaw : "";

  const conditions: SQL[] = [inArray(users.role, [...SELLER_ROLES])];
  if (campus) conditions.push(eq(users.campusId, campus));
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(
      ilike(users.fullName, like),
      ilike(users.email, like),
      ilike(users.shopName, like),
    );
    if (search) conditions.push(search);
  }
  const where = and(...conditions);

  const [countRow] = await db.select({ value: count() }).from(users).where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      status: users.status,
      verifiedAt: users.studentVerifiedAt,
      verificationExpiresAt: users.studentVerificationExpiresAt,
      shopName: users.shopName,
      bio: users.bio,
      shopLocation: users.shopLocation,
      openHours: users.openHours,
      campusName: campuses.name,
    })
    .from(users)
    .leftJoin(campuses, eq(campuses.id, users.campusId))
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const ids = rows.map((r) => r.id);
  const [listingRows, warningRows] = await Promise.all([
    ids.length
      ? db
          .select({ sellerId: listings.sellerId, status: listings.status })
          .from(listings)
          .where(inArray(listings.sellerId, ids))
      : Promise.resolve([] as { sellerId: string; status: string }[]),
    ids.length
      ? db
          .select({ userId: sellerWarnings.userId, reason: sellerWarnings.reason, createdAt: sellerWarnings.createdAt })
          .from(sellerWarnings)
          .where(inArray(sellerWarnings.userId, ids))
          .orderBy(desc(sellerWarnings.createdAt))
      : Promise.resolve([] as { userId: string; reason: string; createdAt: Date }[]),
  ]);

  const activeBySeller = new Map<string, number>();
  for (const l of listingRows) {
    if (l.status === "ACTIVE") activeBySeller.set(l.sellerId, (activeBySeller.get(l.sellerId) ?? 0) + 1);
  }
  const warningsBySeller = new Map<string, { count: number; latest?: { reason: string; at: Date } }>();
  for (const w of warningRows) {
    const entry = warningsBySeller.get(w.userId) ?? { count: 0 };
    entry.count += 1;
    if (!entry.latest) entry.latest = { reason: w.reason, at: w.createdAt };
    warningsBySeller.set(w.userId, entry);
  }

  const filters = { q, campus };

  return (
    <>
      <div className="admin-note">
        <StoreIcon />
        <span>
          Edit a seller shop here. Changes show on the public shop page at once. The seller gets a
          notification when you save. Warnings you send from here also appear in the Users tab.
        </span>
      </div>

      <AdminToolbar
        tab="shops"
        q={q}
        placeholder="Search seller name, email, or shop name"
        selects={[
          {
            name: "campus",
            label: "University",
            value: campus,
            options: [
              { value: "", label: "Any university" },
              ...campusRows.map((c) => ({ value: c.id, label: c.name })),
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<StoreIcon size={20} />}
            title={q || campus ? "No seller shops match these filters" : "No seller shops yet"}
            description={
              q || campus
                ? "Change the filters to see more shops."
                : "Shops appear here after a student creates a seller account."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Seller</th>
                  <th className="num">Live listings</th>
                  <th>Warnings</th>
                  <th>Shop details</th>
                  <th className="actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const warn = warningsBySeller.get(row.id);
                  const live = activeBySeller.get(row.id) ?? 0;
                  return (
                    <tr key={row.id}>
                      <td data-label="Seller">
                        <div className="cell-main">
                          <b>{row.fullName}</b>
                          <small className="wrap-text">{row.email}</small>
                          <small className="wrap-text">
                            {row.campusName ?? "No university"}
                            {verificationIsCurrent(row.verifiedAt, row.verificationExpiresAt)
                              ? " · ID verified"
                              : row.verifiedAt
                                ? " · ID check ended"
                                : " · ID not verified"}
                            {row.status === "SUSPENDED" ? " · Suspended" : ""}
                          </small>
                          <small><Link href={`/shop/${row.id}`} target="_blank" rel="noreferrer">View public shop →</Link></small>
                        </div>
                      </td>
                      <td data-label="Live listings" className="num">{live}</td>
                      <td data-label="Warnings">
                        {warn && warn.count > 0 ? (
                          <div>
                            <span className="badge warn">{warn.count} warning{warn.count === 1 ? "" : "s"}</span>
                            {warn.latest && (
                              <small className="wrap-text" style={{ display: "block", marginTop: 4 }}>
                                Latest: {warn.latest.reason} ({warn.latest.at.toLocaleDateString("en-NG")})
                              </small>
                            )}
                          </div>
                        ) : (
                          <small>None</small>
                        )}
                      </td>
                      <td data-label="Shop details">
                        <ActionForm action={updateSellerShopAction} fields={{ userId: row.id }} label="Save shop" align="start" variant="primary">
                          <input name="shopName" defaultValue={row.shopName ?? ""} placeholder="Shop name" maxLength={80} aria-label={`Shop name for ${row.fullName}`} style={{ minWidth: 160 }} />
                          <input name="shopLocation" defaultValue={row.shopLocation ?? ""} placeholder="Pickup area" maxLength={160} aria-label={`Pickup area for ${row.fullName}`} />
                          <input name="openHours" defaultValue={row.openHours ?? ""} placeholder="Opening hours" maxLength={120} aria-label={`Opening hours for ${row.fullName}`} />
                          <textarea name="bio" defaultValue={row.bio ?? ""} placeholder="About this shop" rows={2} maxLength={500} aria-label={`About the shop of ${row.fullName}`} style={{ width: "100%", minWidth: 220 }} />
                        </ActionForm>
                      </td>
                      <td data-label="Action" className="actions">
                        <ActionForm action={warnSellerAction} fields={{ userId: row.id }} label="Warn seller" align="start">
                          <input name="reason" placeholder="Warning reason (10+ characters)" required minLength={10} maxLength={500} aria-label={`Warning reason for ${row.fullName}`} style={{ minWidth: 180 }} />
                          <input name="note" placeholder="Optional note" maxLength={500} aria-label="Optional note" />
                        </ActionForm>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="shops" filters={filters} page={current} total={total} label="Shops" />
    </>
  );
}
