import { and, count, desc, gt, ilike, lte, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { rateLimits } from "@/src/db/schema";
import { clearFinishedRateLimitsAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { EmptyState } from "@/components/ui";
import { AlertIcon } from "@/components/icons";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";

/**
 * Attempt limits in the database. One row per key, for example a sign-in
 * address or an email. A row that is still counting is active. A row whose
 * window has ended is finished and safe to clear.
 */
export async function LimitsSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const page = getPage(sp);
  const now = new Date();

  const conditions: SQL[] = [];
  if (q) conditions.push(ilike(rateLimits.key, `%${escapeLike(q)}%`));
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow, activeRow, finishedRow] = await Promise.all([
    db.select({ value: count() }).from(rateLimits).where(where),
    db.select({ value: count() }).from(rateLimits).where(gt(rateLimits.resetAt, now)),
    db.select({ value: count() }).from(rateLimits).where(lte(rateLimits.resetAt, now)),
  ]);

  const total = countRow[0]?.value ?? 0;
  const active = activeRow[0]?.value ?? 0;
  const finished = finishedRow[0]?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select()
    .from(rateLimits)
    .where(where)
    .orderBy(desc(rateLimits.resetAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  return (
    <>
      <div className="admin-note">
        <AlertIcon />
        <span>
          The app counts attempts for sign-in, sign-up, messages, uploads, reports and new listings.
          A limit that is hit blocks the action until the window ends. Active rows: {active}. Finished
          rows: {finished}. The daily job removes finished rows; the button clears them now.
        </span>
      </div>

      <div className="admin-card-head" style={{ marginBottom: 12 }}>
        <div>
          <h2>Finished rows</h2>
          <p>A finished row no longer blocks anyone. Clearing them keeps the table small.</p>
        </div>
        <ActionForm
          action={clearFinishedRateLimitsAction}
          label="Clear finished rows"
          align="start"
          confirm={{
            title: "Clear finished attempt limits?",
            body: "Only rows whose window has ended are removed. Active limits stay in place.",
            confirmLabel: "Clear rows",
          }}
        />
      </div>

      <AdminToolbar tab="limits" q={q} placeholder="Search a key, for example login-email" />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<AlertIcon size={20} />}
            title={q ? "No limit row matches this search" : "No attempt limits right now"}
            description="A row appears when someone tries an action that is limited."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Key</th>
                  <th className="num">Count</th>
                  <th>Window ends</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td data-label="Key">
                      <small className="wrap-text">{row.key}</small>
                    </td>
                    <td data-label="Count" className="num">
                      {row.count}
                    </td>
                    <td data-label="Window ends">
                      <small>{row.resetAt.toLocaleString("en-NG")}</small>
                    </td>
                    <td data-label="State">
                      <span className={row.resetAt > now ? "badge warn" : "badge neutral"}>
                        {row.resetAt > now ? "Counting" : "Finished"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="limits" filters={{ q }} page={current} total={total} label="Attempt limits" />
    </>
  );
}
