"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { favorites } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";

/** Save or remove a listing for the signed-in user. */
export async function toggleFavoriteAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listingId = String(formData.get("listingId") || "").trim();
  if (!listingId) return;

  const existing = await db
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(and(eq(favorites.userId, user.id), eq(favorites.listingId, listingId)))
    .limit(1);

  if (existing.length) {
    await db
      .delete(favorites)
      .where(and(eq(favorites.userId, user.id), eq(favorites.listingId, listingId)));
  } else {
    await db.insert(favorites).values({ userId: user.id, listingId }).onConflictDoNothing();
  }

  revalidatePath("/saved");
  revalidatePath("/");
  revalidatePath(`/listing/${listingId}`);
}
