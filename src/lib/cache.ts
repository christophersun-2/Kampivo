/**
 * Cache tags. A cached read is dropped only by the action that changes the
 * data behind it, so pages keep serving fast reads between changes.
 * Use revalidateTag(CACHE_TAGS.x) inside the action that writes.
 */
export const CACHE_TAGS = {
  settings: "app-settings",
  categories: "categories",
  campuses: "campuses",
  listingCounts: "listing-counts",
} as const;

/** Seconds a cached read stays fresh even when no write tag arrives. */
export const CACHE_SECONDS = {
  settings: 300,
  categories: 300,
  campuses: 300,
  listingCounts: 60,
} as const;
