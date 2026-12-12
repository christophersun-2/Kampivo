import { unstable_cache } from "next/cache";
import { asc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { categories } from "@/src/db/schema";
import { CATEGORY_LABELS, type CategoryKey } from "@/src/lib/format";
import { CACHE_SECONDS, CACHE_TAGS } from "@/src/lib/cache";

export type ManagedCategory = { key: string; label: string; isActive: boolean; sortOrder: number };

/**
 * All managed categories, in display order. If the table has no rows (or the
 * query fails), fall back to the built-in labels so the marketplace never
 * breaks because of a missing seed row.
 * The result is cached; the category actions drop the cache when they write.
 */
export const getManagedCategories = unstable_cache(
  async (): Promise<ManagedCategory[]> => {
  try {
    const rows = await db
      .select({
        key: categories.key,
        label: categories.label,
        isActive: categories.isActive,
        sortOrder: categories.sortOrder,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.label));
    if (rows.length > 0) return rows;
  } catch {
    // Fall through to the built-in labels.
  }
  return (Object.entries(CATEGORY_LABELS) as [CategoryKey, string][]).map(([key, label], index) => ({
    key,
    label,
    isActive: true,
    sortOrder: (index + 1) * 10,
  }));
  },
  ["managed-categories"],
  { tags: [CACHE_TAGS.categories], revalidate: CACHE_SECONDS.categories },
);

/** Categories that can be picked for a new listing, in display order. */
export async function getActiveCategories(): Promise<ManagedCategory[]> {
  const all = await getManagedCategories();
  return all.filter((category) => category.isActive);
}

/** A label map for read-only display. Includes inactive categories so old listings keep their label. */
export async function getCategoryLabels(): Promise<Record<string, string>> {
  const all = await getManagedCategories();
  const labels: Record<string, string> = { ...CATEGORY_LABELS };
  for (const category of all) labels[category.key] = category.label;
  return labels;
}

/** True when the key exists and is active, so it can be used for a new listing. */
export async function isUsableCategory(key: string): Promise<boolean> {
  const active = await getActiveCategories();
  return active.some((category) => category.key === key);
}

/** True when the key exists at all (active or not). */
export async function isKnownCategory(key: string): Promise<boolean> {
  const all = await getManagedCategories();
  return all.some((category) => category.key === key);
}

/** Make a category key from a label: upper case, spaces to underscores, letters/numbers/underscores only. */
export function categoryKeyFromLabel(label: string): string {
  return label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .slice(0, 40);
}

export { eq };
