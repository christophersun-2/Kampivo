export const PAGE_SIZE = 12;

export type SearchParams = Record<string, string | string[] | undefined>;

/** Read one query value as text. */
export function getParam(sp: SearchParams, key: string): string {
  const value = sp[key];
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").trim();
}

export function getPage(sp: SearchParams): number {
  const n = Number.parseInt(getParam(sp, "page"), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function getTab(sp: SearchParams): string {
  return getParam(sp, "tab") || "overview";
}

/** Build an /admin link and keep the current filters. */
export function adminHref(
  tab: string,
  filters: Record<string, string | number | undefined> = {},
  page?: number,
): string {
  const params = new URLSearchParams();
  params.set("tab", tab);
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    const text = String(value).trim();
    if (text) params.set(key, text);
  }
  if (page && page > 1) params.set("page", String(page));
  return `/admin?${params.toString()}`;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

export function clampPage(page: number, total: number): number {
  return Math.min(Math.max(1, page), pageCount(total));
}

/** Short text for a page range, for example "13–24 of 57". */
export function rangeText(total: number, page: number): string {
  if (total === 0) return "No records";
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  return `${from}–${to} of ${total}`;
}
