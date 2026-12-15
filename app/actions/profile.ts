"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { adminAuditLog, deletionRequests, sessions, users } from "@/src/db/schema";
import { createSession, getCurrentUserSecrets, invalidateSessionCache, requireUser } from "@/src/lib/auth";
import { hashPassword, newId, verifyPassword } from "@/src/lib/crypto";
import { deleteObject, putObject, UploadError } from "@/src/lib/storage";
import { isLeakedPassword } from "@/src/lib/password-check";
import { verificationIsCurrent } from "@/src/lib/verification";

export type ProfileState = { ok?: string; error?: string };

const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^0\d{10}$/, "Enter a Nigerian phone number, for example 08031234567."),
});

export async function updateProfileAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details and try again." };
  }

  await db
    .update(users)
    .set({
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));

  revalidatePath("/account/settings");
  revalidatePath("/dashboard");
  revalidatePath("/", "layout");
  return { ok: "Your profile is saved." };
}

export async function updateAvatarAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await requireUser();
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose a photo first." };
  }

  let key: string;
  try {
    key = await putObject("avatars", file, user.id);
  } catch (err) {
    return { error: err instanceof UploadError ? err.message : "The upload failed. Try again." };
  }

  await db.update(users).set({ avatarKey: key, updatedAt: new Date() }).where(eq(users.id, user.id));
  if (user.avatarKey) await deleteObject(user.avatarKey);

  revalidatePath("/account/settings");
  revalidatePath("/dashboard");
  revalidatePath("/", "layout");
  return { ok: "Your photo is updated." };
}

export async function changePasswordAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await requireUser();
  const current = String(formData.get("currentPassword") || "");
  const next = String(formData.get("newPassword") || "");
  const confirm = String(formData.get("confirmPassword") || "");

  if (!current || !next || !confirm) return { error: "Fill in all three password fields." };
  const secrets = await getCurrentUserSecrets();
  if (!secrets) return { error: "Your session has ended. Sign in again." };
  if (!verifyPassword(current, secrets.passwordHash)) {
    return { error: "Your current password is not correct." };
  }
  if (next.length < 8) return { error: "Use at least 8 characters for the new password." };
  if (next !== confirm) return { error: "The new passwords do not match." };
  if (next === current) return { error: "Choose a password you have not used here before." };
  if (await isLeakedPassword(next)) return { error: "That password appears in known data breaches. Choose a different password." };

  await db
    .update(users)
    .set({ passwordHash: hashPassword(next), updatedAt: new Date() })
    .where(eq(users.id, user.id));

  // Sign out every other device, then start a fresh session for this one.
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  invalidateSessionCache(user.id);
  await createSession(user.id);

  return { ok: "Your password is changed. Other devices are signed out." };
}


const shopSchema = z.object({
  shopName: z.string().trim().max(80).optional().default(""),
  bio: z.string().trim().max(500).optional().default(""),
  shopLocation: z.string().trim().max(160).optional().default(""),
  openHours: z.string().trim().max(120).optional().default(""),
});

/**
 * Ask for account deletion. A student only sends the request here. An admin
 * decides in the admin panel. The account stays usable until the admin
 * approves. The request needs the current password, so a person who holds
 * someone else's signed-in browser cannot request deletion by accident.
 */
export async function requestDeletionAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await requireUser();
  if (user.role === "ADMIN" || user.adminRole) {
    return { error: "Admins cannot request deletion here. Ask another admin in the Deletions section." };
  }
  const password = String(formData.get("password") || "");
  const secrets = await getCurrentUserSecrets();
  if (!secrets) return { error: "Your session has ended. Sign in again." };
  if (!password || !verifyPassword(password, secrets.passwordHash)) {
    return { error: "Enter your current password correctly to request deletion." };
  }
  const reason = String(formData.get("reason") || "").trim().slice(0, 500);
  const pending = await db
    .select({ id: deletionRequests.id })
    .from(deletionRequests)
    .where(and(eq(deletionRequests.userId, user.id), eq(deletionRequests.status, "PENDING")))
    .limit(1);
  if (pending.length) {
    return { ok: "Your deletion request is already waiting for an admin. You can keep using your account until an admin decides." };
  }
  await db.insert(deletionRequests).values({
    id: newId(),
    userId: user.id,
    reason,
    status: "PENDING",
  });
  revalidatePath("/account/settings");
  revalidatePath("/dashboard");
  return { ok: "Deletion requested. An admin will review it. Your account stays open until an admin approves." };
}

/**
 * Cancel a pending deletion request. The student can do this while the
 * request is still waiting. After an admin approves, the account is gone.
 */
export async function cancelDeletionAction(_prev: ProfileState, _formData?: FormData): Promise<ProfileState> {
  const user = await requireUser();
  await db
    .delete(deletionRequests)
    .where(and(eq(deletionRequests.userId, user.id), eq(deletionRequests.status, "PENDING")));
  revalidatePath("/account/settings");
  revalidatePath("/dashboard");
  return { ok: "Your deletion request is cancelled. Your account stays open." };
}

/**
 * A buyer-only student asks to sell. This changes the account type to
 * "buy and sell" in the same row. Name, email, campus, password, saved
 * items, chats and notifications stay exactly as they are. Nothing is
 * deleted. The shop fields stay empty until the student fills them.
 * The Student ID check already ran, so a verified buyer can sell at
 * once. An unverified buyer must still send a Student ID.
 */
export async function applyToSellAction(
  _prev: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const user = await requireUser();
  if (user.role === "ADMIN" || user.adminRole) {
    return { error: "Admin accounts cannot apply to sell." };
  }
  if (user.role !== "BUYER") {
    return { ok: "Your account can already sell." };
  }
  const mode = String(formData.get("mode") || "BOTH").trim().toUpperCase();
  if (mode !== "BOTH" && mode !== "SELLER") {
    return { error: "Choose buy and sell, or sell only." };
  }
  const previousRole = user.role;
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ role: mode as "BOTH" | "SELLER", updatedAt: now })
        .where(and(eq(users.id, user.id), eq(users.role, "BUYER")))
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          role: users.role,
          status: users.status,
          campusId: users.campusId,
          studentIdNumber: users.studentIdNumber,
          studentVerifiedAt: users.studentVerifiedAt,
          studentVerificationExpiresAt: users.studentVerificationExpiresAt,
          avatarKey: users.avatarKey,
          shopName: users.shopName,
          bio: users.bio,
          shopLocation: users.shopLocation,
          openHours: users.openHours,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });
      const current = updated[0];
      if (!current) throw new Error("Account not found during seller application.");
      const serializeDate = (value: Date | null | undefined) => (value ? value.toISOString() : null);
      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: user.id,
        action: "Buyer applied to sell",
        targetType: "user",
        targetId: user.id,
        meta: {
          previous: {
            role: previousRole,
            email: user.email,
            fullName: user.fullName,
            phone: user.phone,
            status: user.status,
            campusId: user.campusId,
            studentIdNumber: user.studentIdNumber,
            studentVerified: verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt),
            studentVerifiedAt: serializeDate(user.studentVerifiedAt),
            hasAvatar: Boolean(user.avatarKey),
            avatarKey: user.avatarKey,
            shopName: user.shopName,
            bio: user.bio,
            shopLocation: user.shopLocation,
            openHours: user.openHours,
            createdAt: serializeDate(user.createdAt),
            updatedAt: serializeDate(user.updatedAt),
          },
          current: {
            role: current.role,
            email: current.email,
            fullName: current.fullName,
            phone: current.phone,
            status: current.status,
            campusId: current.campusId,
            studentIdNumber: current.studentIdNumber,
            studentVerified: verificationIsCurrent(current.studentVerifiedAt, current.studentVerificationExpiresAt),
            studentVerifiedAt: serializeDate(current.studentVerifiedAt),
            hasAvatar: Boolean(current.avatarKey),
            avatarKey: current.avatarKey,
            shopName: current.shopName,
            bio: current.bio,
            shopLocation: current.shopLocation,
            openHours: current.openHours,
            createdAt: serializeDate(current.createdAt),
            updatedAt: serializeDate(current.updatedAt),
          },
        },
      });
    });
  } catch (error) {
    console.error("[profile] apply to sell failed", error);
    return { error: "Your account could not be changed. Try again." };
  }
  invalidateSessionCache(user.id);
  revalidatePath("/dashboard");
  revalidatePath("/account/settings");
  revalidatePath("/", "layout");
  return {
    ok: verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt)
      ? "You are now set to sell. Your saved items, chats and history are unchanged. You can post a listing now."
      : "You are now set to sell. Send your Student ID below to finish. Your saved items, chats and history are unchanged.",
  };
}

export async function updateShopAction(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const user = await requireUser();
  if (user.role !== "SELLER" && user.role !== "BOTH") {
    return { error: "Apply to sell first before you set up a shop." };
  }
  const parsed = shopSchema.safeParse({
    shopName: formData.get("shopName") ?? "",
    bio: formData.get("bio") ?? "",
    shopLocation: formData.get("shopLocation") ?? "",
    openHours: formData.get("openHours") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the shop details and try again." };
  }
  await db
    .update(users)
    .set({
      shopName: parsed.data.shopName || null,
      bio: parsed.data.bio || null,
      shopLocation: parsed.data.shopLocation || null,
      openHours: parsed.data.openHours || null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));
  revalidatePath("/account/settings");
  revalidatePath("/dashboard");
  revalidatePath(`/shop/${user.id}`);
  revalidatePath("/", "layout");
  return { ok: "Your shop details are saved. Buyers see them on your shop page." };
}

