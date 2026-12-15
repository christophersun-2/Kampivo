"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { adminAuditLog, users } from "@/src/db/schema";
import { adminCan, getCurrentUser, getCurrentUserSecrets, rotateSessionToken } from "@/src/lib/auth";
import { hashToken, newId, verifyPassword } from "@/src/lib/crypto";
import { newTwoFactorSecret, verifyTwoFactorCode } from "@/src/lib/two-factor";
import { rateLimit } from "@/src/lib/rate-limit";

/**
 * Admin two-step sign-in (TOTP). Every admin manages their own two-step
 * sign-in here. A super admin can turn it off for another admin who lost
 * their phone, and that reset is written to the audit log.
 *
 * Setup is two steps: start creates a secret and shows the QR code, then the
 * admin types one code from the app. Only a correct code turns it on, so a
 * secret that was never scanned cannot lock anyone out.
 */
export type TwoFactorState = { ok?: string; error?: string };

async function currentAdmin() {
  const user = await getCurrentUser();
  if (!adminCan(user, "security")) return null;
  return user;
}

export async function startTwoFactorSetupAction(
  _prev: TwoFactorState,
  _formData: FormData,
): Promise<TwoFactorState> {
  const admin = await currentAdmin();
  if (!admin) return { error: "You do not have permission to change two-step sign-in." };
  if (admin.twoFactorEnabledAt) return { error: "Two-step sign-in is already on for your account." };

  await db
    .update(users)
    .set({ twoFactorSecret: newTwoFactorSecret(), updatedAt: new Date() })
    .where(eq(users.id, admin.id));

  revalidatePath("/admin");
  return { ok: "Scan the QR code with your app, then type the 6-digit code below." };
}

export async function confirmTwoFactorAction(
  _prev: TwoFactorState,
  formData: FormData,
): Promise<TwoFactorState> {
  const admin = await currentAdmin();
  if (!admin) return { error: "You do not have permission to change two-step sign-in." };
  if (admin.twoFactorEnabledAt) return { ok: "Two-step sign-in is already on." };
  const secrets = await getCurrentUserSecrets();
  if (!secrets?.twoFactorSecret) {
    return { error: "Start the setup first, so we can show you a QR code." };
  }

  // A wrong code is counted, so a stolen password cannot guess the 6 digits.
  if (!(await rateLimit(`2fa-setup:${admin.id}`, 8, 10 * 60 * 1000)).ok) {
    return { error: "Too many wrong codes. Wait a few minutes and try again." };
  }

  if (!verifyTwoFactorCode(String(formData.get("code") || ""), secrets.twoFactorSecret)) {
    return { error: "That code is not correct. Wait for the next code and try again." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ twoFactorEnabledAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, admin.id));
      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: "Turn on admin 2FA",
        targetType: "admin",
        targetId: admin.id,
        meta: { email: admin.email },
      });
    });
  } catch (error) {
    console.error("[2fa] enable failed", error);
    return { error: "Two-step sign-in was not turned on. Try again." };
  }

  // Rotate the session cookie now that the account has a new security level.
  await rotateSessionToken();
  revalidatePath("/admin");
  return { ok: "Two-step sign-in is on. The next admin sign-in asks for a code." };
}

export async function disableTwoFactorAction(
  _prev: TwoFactorState,
  formData: FormData,
): Promise<TwoFactorState> {
  const admin = await currentAdmin();
  if (!admin) return { error: "You do not have permission to change two-step sign-in." };
  const secrets = await getCurrentUserSecrets();
  if (!admin.twoFactorEnabledAt || !secrets?.twoFactorSecret) {
    return { error: "Two-step sign-in is not on for your account." };
  }

  if (!(await rateLimit(`2fa-off:${admin.id}`, 8, 10 * 60 * 1000)).ok) {
    return { error: "Too many attempts. Wait a few minutes and try again." };
  }

  const password = String(formData.get("password") || "");
  if (!password || !verifyPassword(password, secrets.passwordHash)) {
    return { error: "Your password is not correct." };
  }
  if (!verifyTwoFactorCode(String(formData.get("code") || ""), secrets.twoFactorSecret)) {
    return { error: "That code is not correct. Check your app and try again." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ twoFactorSecret: null, twoFactorEnabledAt: null, updatedAt: new Date() })
        .where(eq(users.id, admin.id));
      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: "Turn off admin 2FA",
        targetType: "admin",
        targetId: admin.id,
        meta: { email: admin.email },
      });
    });
  } catch (error) {
    console.error("[2fa] disable failed", error);
    return { error: "Two-step sign-in was not turned off. Try again." };
  }

  await rotateSessionToken();
  revalidatePath("/admin");
  return { ok: "Two-step sign-in is off. Sign-in asks for the password only." };
}

/** Super admin: turn off two-step for an admin who lost their phone. */
export async function resetAdminTwoFactorAction(
  _prev: TwoFactorState,
  formData: FormData,
): Promise<TwoFactorState> {
  const actor = await getCurrentUser();
  if (!adminCan(actor, "admins")) return { error: "Only a super admin can reset another admin." };

  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose an admin." };

  const rows = await db
    .select({ id: users.id, email: users.email, fullName: users.fullName, twoFactorEnabledAt: users.twoFactorEnabledAt })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  const target = rows[0];
  if (!target) return { error: "That admin account was not found." };
  if (!target.twoFactorEnabledAt) return { error: "That admin does not have two-step sign-in on." };

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ twoFactorSecret: null, twoFactorEnabledAt: null, updatedAt: new Date() })
        .where(eq(users.id, target.id));
      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: actor!.id,
        action: "Reset admin 2FA",
        targetType: "admin",
        targetId: target.id,
        meta: { email: target.email, fullName: target.fullName },
      });
    });
  } catch (error) {
    console.error("[2fa] reset failed", error);
    return { error: "Two-step sign-in was not reset. Try again." };
  }

  revalidatePath("/admin");
  return { ok: `Two-step sign-in is off for ${target.fullName}. They sign in with a password only.` };
}
