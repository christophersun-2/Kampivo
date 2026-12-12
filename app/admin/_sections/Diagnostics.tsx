import { and, count, desc, gte, ilike, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { errorEvents } from "@/src/db/schema";
import { errorHint } from "@/src/lib/diagnostics";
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

const SOURCES = ["request", "action", "client", "job", "startup"] as const;

const SOURCE_LABELS: Record<string, string> = {
  request: "Server request",
  action: "Server action",
  client: "Browser",
  job: "Job",
  startup: "Server start",
};

/**
 * Every caught error, newest first. The reason is the message plus a plain
 * hint for the common database and network codes. A user's error screen shows
 * a digest; search it here to find the exact row.
 */
export async function DiagnosticsSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const source = getParam(sp, "source");
  const page = getPage(sp);

  const conditions: SQL[] = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    conditions.push(
      ilike(errorEvents.message, like),
    );
  }
  if (source) conditions.push(ilike(errorEvents.source, source));
  const where = conditions.length ? and(...conditions) : undefined;

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [countRow, dayRow, weekRow] = await Promise.all([
    db.select({ value: count() }).from(errorEvents).where(where),
    db.select({ value: count() }).from(errorEvents).where(gte(errorEvents.createdAt, dayAgo)),
    db.select({ value: count() }).from(errorEvents).where(gte(errorEvents.createdAt, weekAgo)),
  ]);

  const total = countRow[0]?.value ?? 0;
  const lastDay = dayRow[0]?.value ?? 0;
  const lastWeek = weekRow[0]?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select()
    .from(errorEvents)
    .where(where)
    .orderBy(desc(errorEvents.createdAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const filters = { q, source };

  return (
    <>
      <div className="admin-note">
        <AlertIcon />
        <span>
          Each row is one failure the app caught by itself. It shows where the error happened and
          the reason. Yesterday: {lastDay}. Last 7 days: {lastWeek}. The newest 30 days are kept.
        </span>
      </div>

      <AdminToolbar
        tab="diagnostics"
        q={q}
        placeholder="Search the error text or a digest"
        selects={[
          {
            name: "source",
            label: "Source",
            value: source,
            options: [
              { value: "", label: "Any source" },
              ...SOURCES.map((item) => ({ value: item, label: SOURCE_LABELS[item] })),
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<AlertIcon size={20} />}
            title={q || source ? "No errors match these filters" : "No errors recorded"}
            description="When a page or action fails, the reason appears here."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Source</th>
                  <th>Where</th>
                  <th>Reason</th>
                  <th>Code</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const hint = errorHint(row.code, row.message);
                  const details = [row.digest ? `Digest: ${row.digest}` : "", row.stack, row.meta ? JSON.stringify(row.meta, null, 2) : ""]
                    .filter(Boolean)
                    .join("\n\n");
                  return (
                    <tr key={row.id}>
                      <td data-label="When">
                        <small>{row.createdAt.toLocaleString("en-NG")}</small>
                      </td>
                      <td data-label="Source">
                        <span>{SOURCE_LABELS[row.source] ?? row.source}</span>
                      </td>
                      <td data-label="Where">
                        <div className="cell-main">
                          <span className="wrap-text">{row.route ?? "—"}</span>
                          {row.method && <small>{row.method}</small>}
                        </div>
                      </td>
                      <td data-label="Reason">
                        <div className="cell-main">
                          <b className="wrap-text">{row.message}</b>
                          <small className="wrap-text">{row.name}</small>
                          {hint && <small className="wrap-text">{hint}</small>}
                          {details && (
                            <details>
                              <summary>Details</summary>
                              <pre className="wrap-text" style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
                                {details}
                              </pre>
                            </details>
                          )}
                        </div>
                      </td>
                      <td data-label="Code">
                        <small>{row.code ?? "—"}</small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="diagnostics" filters={filters} page={current} total={total} label="Errors" />
    </>
  );
}
