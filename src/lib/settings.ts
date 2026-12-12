import { eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { appSettings } from "@/src/db/schema";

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

export async function getAppSettings(): Promise<AppSettings> {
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
}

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
