import { unstable_cache } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { appSettings } from "@/src/db/schema";
import { CACHE_SECONDS, CACHE_TAGS } from "@/src/lib/cache";

export type AppSettings = {
  siteAnnouncement: string;
  registrationOpen: boolean;
  defaultListingExpiryDays: number;
};

const DEFAULTS: AppSettings = {
  siteAnnouncement: "",
  registrationOpen: true,
  defaultListingExpiryDays: 30,
};

/**
 * Read once and keep the result for a few minutes. The settings action drops
 * the cache, so a change from the admin panel shows at once.
 */
export const getAppSettings = unstable_cache(
  async (): Promise<AppSettings> => {
  try {
    const rows = await db.select().from(appSettings);
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const days = Number(map.get("default_listing_expiry_days") ?? "");
    return {
      siteAnnouncement: map.get("site_announcement") ?? "",
      registrationOpen: (map.get("registration_open") ?? "true") !== "false",
      defaultListingExpiryDays: Number.isFinite(days) && days >= 1 && days <= 365 ? days : 30,
    };
  } catch {
    return DEFAULTS;
  }
  },
  ["app-settings"],
  { tags: [CACHE_TAGS.settings], revalidate: CACHE_SECONDS.settings },
);

export async function setAppSetting(key: string, value: string): Promise<void> {
  const now = new Date();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } });
}

export function expiryDateFromDays(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}
