"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { campuses, savedSearches } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { newId } from "@/src/lib/crypto";
import { rateLimit } from "@/src/lib/rate-limit";

export type SavedSearchState = { ok?: string; error?: string };

const MAX_SAVED_SEARCHES = 20;

function priceToKobo(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

const saveSchema = z.object({
  query: z.string().trim().max(80).optional().default(""),
  category: z.string().trim().max(40).optional().default(""),
  condition: z.string().trim().max(20).optional().default(""),
  campusSlug: z.string().trim().max(80).optional().default(""),
  min: z.string().trim().max(20).optional().default(""),
  max: z.string().trim().max(20).optional().default(""),
  verifiedOnly: z.string().optional().default(""),
});

/** Save the current filter set. A new matching listing sends a notification. */
export async function saveSearchAction(
  _prev: SavedSearchState,
  formData: FormData,
): Promise<SavedSearchState> {
  const user = await requireUser();
  if (user.role === "ADMIN") return { error: "Admin accounts do not use saved searches." };

  const parsed = saveSchema.safeParse({
    query: formData.get("query") ?? "",
    category: formData.get("category") ?? "",
    condition: formData.get("condition") ?? "",
    campusSlug: formData.get("campusSlug") ?? "",
    min: formData.get("min") ?? "",
    max: formData.get("max") ?? "",
    verifiedOnly: formData.get("verifiedOnly") ?? "",
  });
  if (!parsed.success) return { error: "Check the search filters and try again." };

  const data = parsed.data;
  const query = data.query;
  const category = data.category;
  const condition = ["NEW", "LIKE_NEW", "GOOD", "FAIR"].includes(data.condition) ? data.condition : "";
  const minKobo = priceToKobo(data.min);
  const maxKobo = priceToKobo(data.max);
  const verifiedOnly = data.verifiedOnly === "1";
  if (!query && !category && !condition && !data.campusSlug && minKobo === null && maxKobo === null && !verifiedOnly) {
    return { error: "Choose at least one filter before you save the search." };
  }
  if (minKobo !== null && maxKobo !== null && minKobo > maxKobo) {
    return { error: "The minimum price is higher than the maximum price." };
  }

  // Only a slug of an open campus is kept.
  let campusSlug = "";
  if (data.campusSlug) {
    const campusRows = await db
      .select({ slug: campuses.slug })
      .from(campuses)
      .where(and(eq(campuses.slug, data.campusSlug), eq(campuses.isActive, true)))
      .limit(1);
    campusSlug = campusRows[0]?.slug ?? "";
  }

  if (!(await rateLimit(`save-search:${user.id}`, 10, 10 * 60 * 1000)).ok) {
    return { error: "Too many saved searches. Wait a few minutes and try again." };
  }

  const totalRows = await db
    .select({ total: count() })
    .from(savedSearches)
    .where(eq(savedSearches.userId, user.id));
  if (Number(totalRows[0]?.total ?? 0) >= MAX_SAVED_SEARCHES) {
    return { error: `You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Remove one first.` };
  }

  const rows = await db.select().from(savedSearches).where(eq(savedSearches.userId, user.id));
  const duplicate = rows.some(
    (row) =>
      row.query === query &&
      row.category === category &&
      row.condition === condition &&
      row.campusSlug === campusSlug &&
      row.verifiedOnly === verifiedOnly &&
      row.minKobo === minKobo &&
      row.maxKobo === maxKobo,
  );
  if (duplicate) return { ok: "That search is already saved." };

  try {
    await db.insert(savedSearches).values({
      id: newId(),
      userId: user.id,
      query,
      category,
      condition,
      campusSlug,
      minKobo,
      maxKobo,
      verifiedOnly,
    });
  } catch (error) {
    console.error("[saved-searches] save failed", error);
    return { error: "The search was not saved. Try again." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/");
  return { ok: "Search saved. You will get a notification when a new listing matches." };
}

/** Remove one saved search that belongs to the signed-in user. */
export async function deleteSavedSearchAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") || "").trim();
  if (!id) return;
  await db
    .delete(savedSearches)
    .where(and(eq(savedSearches.id, id), eq(savedSearches.userId, user.id)));
  revalidatePath("/dashboard");
  revalidatePath("/");
}
