"use server";

import { redirect } from "next/navigation";
import { revalidatePath, revalidateTag } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { listingImages, listings } from "@/src/db/schema";
import { requireUser } from "@/src/lib/auth";
import { putObject, UploadError, deleteObject } from "@/src/lib/storage";
import { nairaToKobo, CONDITION_LABELS } from "@/src/lib/format";
import { getManagedCategories, isUsableCategory } from "@/src/lib/categories";
import { expiryDateFromDays, getAppSettings } from "@/src/lib/settings";
import { notifications } from "@/src/db/schema";
import { conversations } from "@/src/db/schema";
import { newId } from "@/src/lib/crypto";
import { CACHE_TAGS } from "@/src/lib/cache";
import { rateLimit } from "@/src/lib/rate-limit";
import { riskFlagsText, scamFlags } from "@/src/lib/moderation";
import { verificationIsCurrent } from "@/src/lib/verification";

export type ListingState = { error?: string };

const schema = z.object({
  title: z.string().trim().min(5, "Give the item a clear title.").max(120),
  description: z.string().trim().min(20, "Describe the item in at least 20 characters.").max(3000),
  price: z.string().trim().min(1, "Enter a price."),
  category: z.string().trim().min(1, "Choose a category.").max(40),
  condition: z.enum(Object.keys(CONDITION_LABELS) as [string, ...string[]]),
  location: z.string().trim().min(3, "Enter a pickup location.").max(120),
  quantity: z.string().trim().optional().default("1"),
  expiryDays: z.string().trim().optional().default(""),
});

async function requireVerifiedSeller() {
  const user = await requireUser();
  if (user.role === "BUYER") throw new Error("Apply to sell first. Open Sell. Your buyer account stays the same.");
  if (!user.studentVerifiedAt) {
    throw new Error("Your Student ID is not verified yet. Submit it on your dashboard.");
  }
  if (!verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt)) {
    throw new Error("Your yearly Student ID check has expired. Send your Student ID again from your dashboard.");
  }
  return user;
}

export async function createListingAction(_prev: ListingState, formData: FormData): Promise<ListingState> {
  let user;
  try {
    user = await requireVerifiedSeller();
  } catch (err) {
    return { error: err instanceof Error ? err.message : "You cannot sell yet." };
  }

  // A verified seller can post 10 new listings an hour. This stops a spam run.
  if (!(await rateLimit(`listing-create:${user.id}`, 10, 60 * 60 * 1000)).ok) {
    return { error: "Too many new listings. Wait an hour and try again." };
  }

  const parsed = schema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    price: formData.get("price"),
    category: formData.get("category"),
    condition: formData.get("condition"),
    location: formData.get("location"),
    quantity: formData.get("quantity") ?? "1",
    expiryDays: formData.get("expiryDays") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  }

  const qty = Number(parsed.data.quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: "Quantity must be between 1 and 99." };
  const settingsNow = await getAppSettings();
  const expiryRaw = String(parsed.data.expiryDays || "").trim();
  const expiryDays = expiryRaw ? Number(expiryRaw) : settingsNow.defaultListingExpiryDays;
  if (!Number.isInteger(expiryDays) || expiryDays < 1 || expiryDays > 365) return { error: "Expiry must be between 1 and 365 days." };

  const priceKobo = nairaToKobo(parsed.data.price);
  if (priceKobo < 10000) return { error: "The price must be at least ₦100." };
  if (priceKobo > 500_000_000) return { error: "The price is too high. Contact support for expensive items." };

  // The category must be one the admin shows for new listings.
  if (!(await isUsableCategory(parsed.data.category))) return { error: "Choose an available category. That one is no longer offered." };

  // Photos arrive two ways: keys from the browser uploader (with a real
  // progress bar) or files sent with the form. Keys must belong to this user.
  const sentKeys = formData
    .getAll("imageKeys")
    .map((value) => String(value).trim())
    .filter(Boolean);
  if (sentKeys.length > 4) return { error: "You can upload up to 4 photos." };
  const ownKey = new RegExp(`^listings/${user.id}/[0-9a-f-]{36}\\.(jpg|png|webp)$`);
  for (const key of sentKeys) {
    if (!ownKey.test(key)) {
      return { error: "The photos did not match your account. Upload them again." };
    }
  }

  const files = sentKeys.length
    ? []
    : formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > 4) return { error: "You can upload up to 4 photos." };

  const id = newId();
  const uploadedKeys: string[] = [...sentKeys];
  // Photos already in the bucket stay if the form fails, so a second try works.
  const createdKeys: string[] = [];

  // Upload the files first, then write the listing and its photo rows together.
  try {
    for (const file of files) {
      const key = await putObject("listings", file, user.id);
      createdKeys.push(key);
      uploadedKeys.push(key);
    }
  } catch (err) {
    for (const key of createdKeys) await deleteObject(key);
    console.error("[listing upload] failed", err);
    if (err instanceof UploadError) return { error: err.message };
    return { error: "The photo upload failed. Try again." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.insert(listings).values({
        id,
        sellerId: user.id,
        campusId: user.campusId,
        title: parsed.data.title,
        description: parsed.data.description,
        priceKobo,
        category: parsed.data.category as never,
        condition: parsed.data.condition as never,
        location: parsed.data.location,
        quantity: qty,
        expiresAt: expiryDateFromDays(expiryDays),
        status: "PENDING",
        // Phrases scammers use. The moderator sees them; nobody is blocked.
        riskFlags: riskFlagsText(scamFlags(parsed.data.title, parsed.data.description)),
      });

      for (const [index, key] of uploadedKeys.entries()) {
        await tx.insert(listingImages).values({
          id: newId(),
          listingId: id,
          objectKey: key,
          position: index,
        });
      }
    });
  } catch (err) {
    for (const key of createdKeys) await deleteObject(key);
    console.error("[listing create] failed", err);
    return { error: "The listing could not be saved. Try again." };
  }

  revalidateTag(CACHE_TAGS.listingCounts);
  revalidatePath("/");
  revalidatePath("/dashboard");
  redirect(`/listing/${id}`);
}

/**
 * Edit a listing the seller owns. Any change sends the listing back to
 * admin review, so edited text and photos never go live unchecked.
 * A rejected listing can be fixed and sent for review again.
 */
export async function updateListingAction(
  _prev: ListingState,
  formData: FormData,
): Promise<ListingState> {
  let user;
  try {
    user = await requireVerifiedSeller();
  } catch (err) {
    return { error: err instanceof Error ? err.message : "You cannot edit this listing." };
  }

  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose a listing to edit." };

  const parsed = schema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    price: formData.get("price"),
    category: formData.get("category"),
    condition: formData.get("condition"),
    location: formData.get("location"),
    quantity: formData.get("quantity") ?? "1",
    expiryDays: formData.get("expiryDays") ?? "",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  }

  const qtyEdit = Number(parsed.data.quantity);
  if (!Number.isInteger(qtyEdit) || qtyEdit < 1 || qtyEdit > 99) return { error: "Quantity must be between 1 and 99." };
  const settingsEdit = await getAppSettings();
  const expiryRawEdit = String(parsed.data.expiryDays || "").trim();
  const expiryDaysEdit = expiryRawEdit ? Number(expiryRawEdit) : settingsEdit.defaultListingExpiryDays;
  if (!Number.isInteger(expiryDaysEdit) || expiryDaysEdit < 1 || expiryDaysEdit > 365) return { error: "Expiry must be between 1 and 365 days." };

  const priceKobo = nairaToKobo(parsed.data.price);
  if (priceKobo < 10000) return { error: "The price must be at least ₦100." };
  if (priceKobo > 500_000_000) return { error: "The price is too high. Contact support for expensive items." };

  const files = formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > 4) return { error: "You can upload up to 4 photos." };

  const currentRows = await db
    .select({ status: listings.status })
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.sellerId, user.id)))
    .limit(1);
  const current = currentRows[0];
  if (!current) return { error: "That listing no longer exists." };
  if (current.status === "REMOVED" || current.status === "SOLD") {
    return { error: "This listing cannot be edited." };
  }

  const managedUpdate = await getManagedCategories();
  const currentCatRows = await db.select({ category: listings.category }).from(listings).where(eq(listings.id, id)).limit(1);
  const currentCategory = currentCatRows[0]?.category;
  const chosenUpdate = managedUpdate.find((c) => c.key === parsed.data.category);
  if (!chosenUpdate) return { error: "Choose a valid category." };
  if (!chosenUpdate.isActive && parsed.data.category !== currentCategory) return { error: "Choose an available category. That one is no longer offered." };

  const uploadedKeys: string[] = [];
  try {
    for (const file of files) {
      uploadedKeys.push(await putObject("listings", file, user.id));
    }
  } catch (err) {
    for (const key of uploadedKeys) await deleteObject(key);
    console.error("[listing edit upload] failed", err);
    if (err instanceof UploadError) return { error: err.message };
    return { error: "The photo upload failed. Try again." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(listings)
        .set({
          title: parsed.data.title,
          description: parsed.data.description,
          priceKobo,
          category: parsed.data.category as never,
          condition: parsed.data.condition as never,
          location: parsed.data.location,
          quantity: qtyEdit,
          expiresAt: expiryDateFromDays(expiryDaysEdit),
          status: "PENDING",
          riskFlags: riskFlagsText(scamFlags(parsed.data.title, parsed.data.description)),
          rejectionNote: null,
          reviewedById: null,
          reviewedAt: null,
          updatedAt: new Date(),
        })
        .where(and(eq(listings.id, id), eq(listings.sellerId, user.id)));

      if (uploadedKeys.length) {
        await tx.delete(listingImages).where(eq(listingImages.listingId, id));
        for (const [index, key] of uploadedKeys.entries()) {
          await tx.insert(listingImages).values({
            id: newId(),
            listingId: id,
            objectKey: key,
            position: index,
          });
        }
      }
    });
  } catch (err) {
    for (const key of uploadedKeys) await deleteObject(key);
    console.error("[listing edit] failed", err);
    return { error: "The listing could not be saved. Try again." };
  }

  revalidateTag(CACHE_TAGS.listingCounts);
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath(`/listing/${id}`);
  redirect(`/listing/${id}`);
}

export async function setListingStatusAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") || "");
  const status = String(formData.get("status") || "");
  // Sellers can pause a live listing, remove their own listing, or send a
  // paused or rejected listing back for review. They cannot put a listing
  // live on their own: ACTIVE is set only by an admin approval.
  if (!["PAUSED", "REMOVED", "PENDING", "SOLD"].includes(status)) return;

  const rows = await db
    .select({ status: listings.status })
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.sellerId, user.id)))
    .limit(1);
  const current = rows[0]?.status;
  if (!current) return;

  const allowed: Record<string, string[]> = {
    PAUSED: ["ACTIVE"],
    REMOVED: ["PENDING", "ACTIVE", "PAUSED", "REJECTED", "EXPIRED"],
    PENDING: ["PAUSED", "REJECTED", "EXPIRED"],
    SOLD: ["ACTIVE", "PAUSED"],
  };
  if (!allowed[status]?.includes(current)) return;

  const listingTitleRows = await db.select({ title: listings.title }).from(listings).where(eq(listings.id, id)).limit(1);
  const listingTitle = listingTitleRows[0]?.title ?? "An item";

  await db
    .update(listings)
    .set({ status: status as never, updatedAt: new Date(), ...(status === "PENDING" ? { rejectionNote: null, expiresAt: expiryDateFromDays((await getAppSettings()).defaultListingExpiryDays) } : {}) })
    .where(and(eq(listings.id, id), eq(listings.sellerId, user.id), eq(listings.status, current as never)));

  if (status === "SOLD") {
    const buyers = await db
      .select({ buyerId: conversations.buyerId })
      .from(conversations)
      .where(eq(conversations.listingId, id));
    const seen = new Set<string>();
    for (const row of buyers) {
      if (seen.has(row.buyerId)) continue;
      seen.add(row.buyerId);
      await db.insert(notifications).values({
        id: newId(),
        userId: row.buyerId,
        type: "SYSTEM",
        title: "Item marked sold",
        body: `\u201c${listingTitle}\u201d was marked sold by the seller.`,
        link: "/dashboard",
      });
    }
  }

  revalidateTag(CACHE_TAGS.listingCounts);
  revalidatePath("/dashboard");
  revalidatePath("/");
  revalidatePath(`/listing/${id}`);
}
