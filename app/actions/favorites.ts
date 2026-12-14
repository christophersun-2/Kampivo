"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { favorites } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";

export type FavoriteState = { ok?: boolean; saved?: boolean; error?: string };

/**
 * Save or remove a listing for the signed-in user. The result says what the
 * list now holds, so the button and the toast can tell the truth after a
 * failed write as well as a good one.
 */
export async function toggleFavoriteAction(
  _prev: FavoriteState,
  formData: FormData,
): Promise<FavoriteState> {
  const user = await requireUser();
  const listingId = String(formData.get("listingId") || "").trim();
  if (!listingId) return { error: "That listing could not be found." };

  const existing = await db
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(and(eq(favorites.userId, user.id), eq(favorites.listingId, listingId)))
    .limit(1);

  try {
    if (existing.length) {
      await db
        .delete(favorites)
        .where(and(eq(favorites.userId, user.id), eq(favorites.listingId, listingId)));
    } else {
      await db.insert(favorites).values({ userId: user.id, listingId }).onConflictDoNothing();
    }
  } catch (error) {
    console.error("[favorites] toggle failed", error);
    return { saved: existing.length > 0, error: "Your list did not change. Try again." };
  }

  revalidatePath("/saved");
  revalidatePath("/");
  revalidatePath(`/listing/${listingId}`);

  return { ok: true, saved: existing.length === 0 };
}
