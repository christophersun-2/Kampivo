import Link from "next/link";
import { adminHref, pageCount } from "@/app/admin/_lib/query";

/** Page links for a long admin table. */
export function AdminPager({
  tab,
  filters,
  page,
  total,
  label,
}: {
  tab: string;
  filters: Record<string, string | undefined>;
  page: number;
  total: number;
  label: string;
}) {
  const pages = pageCount(total);
  if (pages <= 1) return null;

  const numbers: number[] = [];
  const start = Math.max(1, Math.min(page - 1, pages - 2));
  for (let n = start; n <= Math.min(pages, start + 2); n += 1) numbers.push(n);

  return (
    <nav className="admin-pager" aria-label={`${label} pages`}>
      {page > 1 ? (
        <Link className="btn small" href={adminHref(tab, filters, page - 1)} rel="prev">
          Previous
        </Link>
      ) : (
        <span className="btn small disabled" aria-hidden="true">
          Previous
        </span>
      )}

      <span className="pager-pages">
        {numbers.map((n) => (
          <Link
            key={n}
            href={adminHref(tab, filters, n)}
            className={n === page ? "pager-num active" : "pager-num"}
            aria-current={n === page ? "page" : undefined}
          >
            {n}
          </Link>
        ))}
        {pages > 3 && <span className="pager-more">of {pages}</span>}
      </span>

      {page < pages ? (
        <Link className="btn small" href={adminHref(tab, filters, page + 1)} rel="next">
          Next
        </Link>
      ) : (
        <span className="btn small disabled" aria-hidden="true">
          Next
        </span>
      )}
    </nav>
  );
}
