import { unstable_cache } from "next/cache";
import { asc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses } from "@/src/db/schema";
import { CACHE_SECONDS, CACHE_TAGS } from "@/src/lib/cache";

export type ManagedCampus = {
  id: string;
  name: string;
  slug: string;
  institution: string;
  city: string;
  state: string;
  isActive: boolean;
};

const FALLBACK: ManagedCampus[] = [
  { id: "uniport", name: "UNIPORT", slug: "uniport", institution: "University of Port Harcourt", city: "Port Harcourt", state: "Rivers", isActive: true },
  { id: "rsu", name: "RSU", slug: "rsu", institution: "Rivers State University", city: "Port Harcourt", state: "Rivers", isActive: true },
  { id: "iaue", name: "IAUE", slug: "iaue", institution: "Ignatius Ajuru University of Education", city: "Port Harcourt", state: "Rivers", isActive: false },
];

/** All campuses, cached. The university actions drop the cache when they write. */
export const getManagedCampuses = unstable_cache(
  async (): Promise<ManagedCampus[]> => {
    try {
      const rows = await db.select().from(campuses).orderBy(asc(campuses.name));
      if (rows.length > 0) return rows;
    } catch {}
    return FALLBACK;
  },
  ["managed-campuses"],
  { tags: [CACHE_TAGS.campuses], revalidate: CACHE_SECONDS.campuses },
);

export async function getActiveCampuses(): Promise<ManagedCampus[]> {
  const all = await getManagedCampuses();
  return all.filter((c) => c.isActive);
}

export async function getCampusLabels(): Promise<Record<string, string>> {
  const all = await getManagedCampuses();
  const labels: Record<string, string> = {};
  for (const c of all) labels[c.id] = c.name;
  return labels;
}

export async function isActiveCampus(id: string): Promise<boolean> {
  const all = await getManagedCampuses();
  return all.some((c) => c.id === id && c.isActive);
}

export function slugify(text: string): string {
  return text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}
