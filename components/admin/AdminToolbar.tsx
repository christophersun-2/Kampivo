import Link from "next/link";
import { SearchIcon } from "@/components/icons";
import { adminHref } from "@/app/admin/_lib/query";

export type FilterSelect = {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
};

/**
 * Search and filter bar for one admin section. It is a plain GET form, so the
 * filters survive a reload, a bookmark and the back button.
 */
export function AdminToolbar({
  tab,
  q,
  placeholder,
  selects = [],
  hidden = {},
}: {
  tab: string;
  q: string;
  placeholder: string;
  selects?: FilterSelect[];
  hidden?: Record<string, string>;
}) {
  const active = Boolean(q) || selects.some((select) => select.value);

  return (
    <form className="admin-toolbar" method="get" action="/admin" role="search">
      <input type="hidden" name="tab" value={tab} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}

      <label className="admin-search">
        <span className="sr-only">{placeholder}</span>
        <SearchIcon />
        <input className="input" type="search" name="q" defaultValue={q} placeholder={placeholder} />
      </label>

      {selects.map((select) => (
        <label key={select.name} className="admin-select">
          <span className="sr-only">{select.label}</span>
          <select className="select" name={select.name} defaultValue={select.value}>
            {select.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}

      <button className="btn small" type="submit">
        Apply
      </button>
      {active && (
        <Link className="btn small ghost" href={adminHref(tab)}>
          Clear
        </Link>
      )}
    </form>
  );
}
