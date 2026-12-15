"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/src/lib/db";
import {
  adminAuditLog,
  announcements,
  blockedDetails,
  campuses,
  deletionRequests,
  listingImages,
  listings,
  notifications,
  rateLimits,
  reports,
  sellerWarnings,
  sessions,
  studentVerifications,
  users,
} from "@/src/db/schema";
import { adminCan, getCurrentUser, invalidateSessionCache, type AdminTab, type SessionUser } from "@/src/lib/auth";
import { CACHE_TAGS } from "@/src/lib/cache";
import { hashPassword, newId } from "@/src/lib/crypto";
import { categories } from "@/src/db/schema";
import { categoryKeyFromLabel, isKnownCategory } from "@/src/lib/categories";
import { slugify } from "@/src/lib/universities";
import { setAppSetting } from "@/src/lib/settings";
import { inArray, lt, sql } from "drizzle-orm";
import { deleteObject } from "@/src/lib/storage";
import { blockDeletedDetails, normalizeStudentId } from "@/src/lib/deletion";
import { isLeakedPassword } from "@/src/lib/password-check";
import { sendAccountDeletedEmail } from "@/src/lib/email";
import { alertSensitiveAction } from "@/src/lib/alerts";
import { verificationExpiryFrom } from "@/src/lib/verification";
import { scanBlockReason } from "@/src/lib/scan-queue";
import { notifySavedSearchesForListing } from "@/src/lib/saved-searches";

/** Result of an admin action, shown under the button that started it. */
export type AdminActionState = { ok?: string; error?: string };

/**
 * Server-side permission check for one admin section.
 * Returns null when the signed-in user may not use that section.
 */
async function adminFor(tab: AdminTab): Promise<SessionUser | null> {
  const user = await getCurrentUser();
  if (!adminCan(user, tab)) return null;
  // Two-step sign-in is required for every admin action. The setup actions in
  // admin-two-factor.ts check the role only, so an admin can still turn it on.
  if (!user?.twoFactorEnabledAt) return null;
  return user;
}

/* ---------------------------------------------------------------------------
 * Student ID decisions
 * ------------------------------------------------------------------------ */

export async function reviewVerificationAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const decision = String(formData.get("decision") || "").toUpperCase();
  if (decision !== "APPROVED" && decision !== "REJECTED") {
    return { error: "Choose approve or reject." };
  }
  return decideVerification(formData, decision);
}

export async function approveVerificationAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return decideVerification(formData, "APPROVED");
}

export async function rejectVerificationAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return decideVerification(formData, "REJECTED");
}

async function decideVerification(
  formData: FormData,
  decision: "APPROVED" | "REJECTED",
): Promise<AdminActionState> {
  const admin = await adminFor("verifications");
  if (!admin) return { error: "You do not have permission to review Student IDs." };

  const id = String(formData.get("id") || "").trim();
  const note = String(formData.get("note") || "").trim().slice(0, 300);
  if (!id) return { error: "Choose a Student ID to review." };
  if (decision === "REJECTED" && note.length < 10) {
    return { error: "Write at least 10 characters so the student knows what to fix." };
  }

  const now = new Date();

  // An approved ID must have finished its virus scan first.
  if (decision === "APPROVED") {
    const docRows = await db
      .select({ documentKey: studentVerifications.documentKey })
      .from(studentVerifications)
      .where(and(eq(studentVerifications.id, id), eq(studentVerifications.status, "PENDING")))
      .limit(1);
    const docKey = docRows[0]?.documentKey;
    if (docKey) {
      const blocked = await scanBlockReason([docKey]);
      if (blocked) return { error: blocked };
    }
  }

  try {
    const decided = await db.transaction(async (tx) => {
      // The status condition lives in the UPDATE, so two admins cannot both decide.
      const updated = await tx
        .update(studentVerifications)
        .set({
          status: decision,
          reviewerId: admin.id,
          reviewNote: note || null,
          reviewedAt: now,
        })
        .where(and(eq(studentVerifications.id, id), eq(studentVerifications.status, "PENDING")))
        .returning({
          userId: studentVerifications.userId,
          studentIdNumber: studentVerifications.studentIdNumber,
          documentKey: studentVerifications.documentKey,
        });

      const row = updated[0];
      if (updated.length !== 1 || !row) return null;

      if (decision === "APPROVED") {
        await tx
          .update(users)
          .set({
            studentVerifiedAt: now,
            studentVerificationExpiresAt: verificationExpiryFrom(now),
            studentIdNumber: row.studentIdNumber,
            updatedAt: now,
          })
          .where(eq(users.id, row.userId));
      }

      await tx.insert(notifications).values({
        id: newId(),
        userId: row.userId,
        type: "VERIFICATION",
        title: decision === "APPROVED" ? "Student ID approved" : "Student ID could not be verified",
        body:
          decision === "APPROVED"
            ? "You can now publish listings on Kampivo. Your check is valid for one year. We will ask you to send your Student ID again then."
            : note || "Upload a clearer photo of your Student ID and try again.",
        link: "/dashboard#verification",
      });

      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: decision === "APPROVED" ? "Approve student ID" : "Reject student ID",
        targetType: "student_verification",
        targetId: id,
        meta: { userId: row.userId, note: note || null },
      });

      return row;
    });

    if (!decided) {
      return { error: "Another admin already reviewed this Student ID. Reload the page." };
    }

    if (decision === "APPROVED") invalidateSessionCache(decided.userId);

    // The private photo has done its job. Remove the file and keep the record,
    // so an approved ID is not stored for ever. A file problem never undoes
    // the decision.
    if (decision === "APPROVED") {
      try {
        await deleteObject(decided.documentKey);
        await db
          .update(studentVerifications)
          .set({ documentDeletedAt: new Date() })
          .where(eq(studentVerifications.id, id));
      } catch (error) {
        console.error("[admin] could not remove the Student ID file", error);
      }
    }
  } catch (error) {
    console.error("[admin] verification decision failed", error);
    return { error: "The decision was not saved. Try again." };
  }

  revalidatePath("/admin");
  return {
    ok:
      decision === "APPROVED"
        ? "Student ID approved. The student can now sell."
        : "Student ID rejected. The student can send a new one.",
  };
}

/* ---------------------------------------------------------------------------
 * Listing approval. New and edited listings wait in PENDING. An admin
 * approves to ACTIVE or rejects with a note the seller must fix.
 * ------------------------------------------------------------------------ */

export async function reviewListingAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("listings");
  if (!admin) return { error: "You do not have permission to review listings." };

  const id = String(formData.get("id") || "").trim();
  const decision = String(formData.get("decision") || "").trim().toUpperCase();
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!id) return { error: "Choose a listing to review." };
  if (decision !== "APPROVED" && decision !== "REJECTED") {
    return { error: "Choose approve or reject." };
  }
  if (decision === "REJECTED" && note.length < 10) {
    return { error: "Write at least 10 characters so the seller knows what to fix." };
  }

  const nextStatus = decision === "APPROVED" ? "ACTIVE" : "REJECTED";
  const now = new Date();

  // An approved listing must have finished its virus scans first.
  if (decision === "APPROVED") {
    const imageRows = await db
      .select({ objectKey: listingImages.objectKey })
      .from(listingImages)
      .where(eq(listingImages.listingId, id));
    const blocked = await scanBlockReason(imageRows.map((row) => row.objectKey));
    if (blocked) return { error: blocked };
  }

  try {
    const decided = await db.transaction(async (tx) => {
      const updated = await tx
        .update(listings)
        .set({
          status: nextStatus,
          rejectionNote: decision === "REJECTED" ? note : null,
          reviewedById: admin.id,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(and(eq(listings.id, id), eq(listings.status, "PENDING")))
        .returning({ title: listings.title, sellerId: listings.sellerId });

      const row = updated[0];
      if (updated.length !== 1 || !row) return null;

      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: decision === "APPROVED" ? "Approve listing" : "Reject listing",
        targetType: "listing",
        targetId: id,
        meta: { title: row.title, sellerId: row.sellerId, note: note || null },
      });

      await tx.insert(notifications).values({
        id: newId(),
        userId: row.sellerId,
        type: "MODERATION",
        title: decision === "APPROVED" ? "Listing approved" : "Listing needs changes",
        body:
          decision === "APPROVED"
            ? `“${row.title}” is now live on the marketplace.`
            : `“${row.title}” was not approved. ${note}`,
        link: "/dashboard#listings",
      });

      return row;
    });

    if (!decided) {
      return { error: "Another admin already reviewed this listing. Reload the page." };
    }

    if (decision === "APPROVED") {
      await notifySavedSearchesForListing(id);
    }

    revalidateTag(CACHE_TAGS.listingCounts);
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath(`/listing/${id}`);
    return {
      ok:
        decision === "APPROVED"
          ? `“${decided.title}” is live now.`
          : `“${decided.title}” was rejected. The seller can fix and resubmit it.`,
    };
  } catch (error) {
    console.error("[admin] listing review failed", error);
    return { error: "The decision was not saved. Try again." };
  }
}

/* ---------------------------------------------------------------------------
 * Reports queue
 * ------------------------------------------------------------------------ */

export async function resolveReportAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("reports");
  if (!admin) return { error: "You do not have permission to handle reports." };

  const id = String(formData.get("id") || "").trim();
  const decision = String(formData.get("decision") || "").trim().toUpperCase();
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!id) return { error: "Choose a report first." };
  if (decision !== "ACTIONED" && decision !== "DISMISSED") {
    return { error: "Choose action this report or dismiss it." };
  }

  const now = new Date();

  try {
    const decided = await db.transaction(async (tx) => {
      const updated = await tx
        .update(reports)
        .set({ status: decision, resolvedById: admin.id, resolutionNote: note || null, resolvedAt: now })
        .where(and(eq(reports.id, id), eq(reports.status, "OPEN")))
        .returning({
          id: reports.id,
          targetType: reports.targetType,
          listingId: reports.listingId,
          reportedUserId: reports.reportedUserId,
          reason: reports.reason,
          reporterId: reports.reporterId,
        });

      const row = updated[0];
      if (updated.length !== 1 || !row) return null;

      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: decision === "ACTIONED" ? "Action report" : "Dismiss report",
        targetType: "report",
        targetId: id,
        meta: {
          targetType: row.targetType,
          listingId: row.listingId,
          reportedUserId: row.reportedUserId,
          reason: row.reason,
          note: note || null,
        },
      });

      await tx.insert(notifications).values({
        id: newId(),
        userId: row.reporterId,
        type: "SYSTEM",
        title: decision === "ACTIONED" ? "Report handled" : "Report reviewed",
        body:
          decision === "ACTIONED"
            ? "Thank you. We took action on the item you reported."
            : "Thank you. We reviewed your report and took no action this time.",
        link: "/notifications",
      });

      return row;
    });

    if (!decided) {
      return { error: "Another admin already handled this report. Reload the page." };
    }

    revalidateTag(CACHE_TAGS.listingCounts);
    revalidatePath("/admin");
    revalidatePath("/");
    return {
      ok: decision === "ACTIONED" ? "Report marked as actioned." : "Report dismissed.",
    };
  } catch (error) {
    console.error("[admin] report decision failed", error);
    return { error: "The decision was not saved. Try again." };
  }
}

/* ---------------------------------------------------------------------------
 * Listings
 * ------------------------------------------------------------------------ */

export async function removeListingAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("listings");
  if (!admin) return { error: "You do not have permission to change listings." };

  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose a listing first." };

  try {
    const removed = await db.transaction(async (tx) => {
      const updated = await tx
        .update(listings)
        .set({ status: "REMOVED", updatedAt: new Date() })
        .where(and(eq(listings.id, id), ne(listings.status, "REMOVED")))
        .returning({ title: listings.title, sellerId: listings.sellerId });

      const row = updated[0];
      if (updated.length !== 1 || !row) return null;

      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: "Remove listing",
        targetType: "listing",
        targetId: id,
        meta: { title: row.title, sellerId: row.sellerId },
      });

      await tx.insert(notifications).values({
        id: newId(),
        userId: row.sellerId,
        type: "MODERATION",
        title: "Listing removed",
        body: `“${row.title}” was removed by an admin. Contact support if you think this is wrong.`,
        link: "/dashboard#listings",
      });

      return row;
    });

    if (!removed) return { error: "This listing is already removed." };

    revalidateTag(CACHE_TAGS.listingCounts);
    revalidatePath("/admin");
    revalidatePath("/");
    return { ok: `Removed “${removed.title}” from the marketplace.` };
  } catch (error) {
    console.error("[admin] listing removal failed", error);
    return { error: "The listing was not removed. Try again." };
  }
}

/* ---------------------------------------------------------------------------
 * Users
 * ------------------------------------------------------------------------ */

export async function toggleUserStatusAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("users");
  if (!admin) return { error: "You do not have permission to change accounts." };

  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose an account first." };
  if (id === admin.id) return { error: "You cannot change your own account here." };

  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
  const target = rows[0];
  if (!target) return { error: "That account no longer exists." };
  if (target.role === "ADMIN" || target.adminRole) {
    return { error: "Admin accounts cannot be suspended from this panel." };
  }

  const nextStatus = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
  const now = new Date();

  try {
    const changed = await db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ status: nextStatus, updatedAt: now })
        .where(and(eq(users.id, id), eq(users.status, target.status)))
        .returning({ id: users.id });

      if (updated.length !== 1) return false;

      // Sign the person out of every device when the account is suspended.
      if (nextStatus === "SUSPENDED") {
        await tx.delete(sessions).where(eq(sessions.userId, id));
      }

      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: nextStatus === "SUSPENDED" ? "Suspend user" : "Restore user",
        targetType: "user",
        targetId: id,
        meta: { email: target.email, fullName: target.fullName },
      });

      return true;
    });

    if (!changed) {
      return { error: "The account changed while you were working. Reload the page." };
    }
    invalidateSessionCache(id);
  } catch (error) {
    console.error("[admin] user status change failed", error);
    return { error: "The account was not changed. Try again." };
  }

  revalidatePath("/admin");
  return {
    ok:
      nextStatus === "SUSPENDED"
        ? `${target.fullName} is suspended and signed out.`
        : `${target.fullName} can sign in again.`,
  };
}

/* ---------------------------------------------------------------------------
 * Admin accounts. Only a SUPER_ADMIN may use this section.
 * The last active SUPER_ADMIN cannot lose that role or be disabled.
 * ------------------------------------------------------------------------ */

const ADMIN_ROLES = ["SUPER_ADMIN", "MODERATOR", "DISPUTE_OFFICER", "FINANCE_ADMIN", "SUPPORT"] as const;
type AdminRole = (typeof ADMIN_ROLES)[number];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isSuperAdminRole(role: string | null | undefined): boolean { return role === "SUPER_ADMIN"; }

async function countActiveSuperAdmins(excludeId?: string): Promise<number> {
  const rows = await db.select({ id: users.id }).from(users).where(and(eq(users.role, "ADMIN"), eq(users.adminRole, "SUPER_ADMIN"), eq(users.status, "ACTIVE")));
  return rows.filter((r) => r.id !== excludeId).length;
}

export async function createAdminAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("admins");
  if (!actor) return { error: "Only a super admin can create admin accounts." };
  const fullName = String(formData.get("fullName") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const roleRaw = String(formData.get("adminRole") || "MODERATOR").trim().toUpperCase();
  if (fullName.length < 2) return { error: "Write the admin's full name." };
  if (!EMAIL_RE.test(email)) return { error: "Write a valid email address." };
  if (password.length < 10) return { error: "Use a password of at least 10 characters for an admin account." };
  if (await isLeakedPassword(password)) return { error: "That password appears in known data breaches. Choose a different password." };
  if (!(ADMIN_ROLES as readonly string[]).includes(roleRaw)) return { error: "Choose a valid admin role." };
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) return { error: "An account with that email already exists." };
  const now = new Date();
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ id, fullName, email, passwordHash: hashPassword(password), role: "ADMIN", adminRole: roleRaw as AdminRole, status: "ACTIVE", createdAt: now, updatedAt: now });
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Create admin", targetType: "admin", targetId: id, meta: { email, fullName, adminRole: roleRaw } });
    });
  } catch (error) { console.error("[admin] create admin failed", error); return { error: "The admin account was not created. Try again." }; }
  revalidatePath("/admin");
  void alertSensitiveAction({
    action: "Create admin",
    actor: `${actor.fullName} (${actor.email})`,
    detail: `New ${roleRaw.replace(/_/g, " ")} admin: ${fullName} <${email}>`,
  });
  return { ok: `Admin account created for ${email} (${roleRaw.replace(/_/g, " ")}).` };
}

export async function setAdminRoleAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("admins");
  if (!actor) return { error: "Only a super admin can change admin roles." };
  const id = String(formData.get("id") || "").trim();
  const roleRaw = String(formData.get("adminRole") || "").trim().toUpperCase();
  if (!id) return { error: "Choose an admin account first." };
  if (!(ADMIN_ROLES as readonly string[]).includes(roleRaw)) return { error: "Choose a valid admin role." };
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1); const target = rows[0];
  if (!target || target.role !== "ADMIN") return { error: "That admin account no longer exists." };
  if (target.adminRole === roleRaw) return { ok: "The role is already set." };
  if (isSuperAdminRole(target.adminRole) && !isSuperAdminRole(roleRaw) && target.status === "ACTIVE") {
    const others = await countActiveSuperAdmins(id);
    if (others === 0) return { error: "This is the last active super admin. Create another super admin first." };
  }
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set({ adminRole: roleRaw as AdminRole, updatedAt: now }).where(eq(users.id, id));
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Change admin role", targetType: "admin", targetId: id, meta: { email: target.email, from: target.adminRole, to: roleRaw } });
    });
  } catch (error) { console.error("[admin] change admin role failed", error); return { error: "The role was not changed. Try again." }; }
  revalidatePath("/admin");
  return { ok: `${target.fullName} is now ${roleRaw.replace(/_/g, " ")}.` };
}

export async function toggleAdminStatusAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("admins");
  if (!actor) return { error: "Only a super admin can disable admin accounts." };
  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose an admin account first." };
  if (id === actor.id) return { error: "You cannot disable your own account here." };
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1); const target = rows[0];
  if (!target || target.role !== "ADMIN") return { error: "That admin account no longer exists." };
  const nextStatus = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
  if (nextStatus === "SUSPENDED" && isSuperAdminRole(target.adminRole)) {
    const others = await countActiveSuperAdmins(id);
    if (others === 0) return { error: "This is the last active super admin. Create another super admin first." };
  }
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set({ status: nextStatus, updatedAt: now }).where(eq(users.id, id));
      if (nextStatus === "SUSPENDED") await tx.delete(sessions).where(eq(sessions.userId, id));
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: nextStatus === "SUSPENDED" ? "Disable admin" : "Enable admin", targetType: "admin", targetId: id, meta: { email: target.email, adminRole: target.adminRole } });
    });
  } catch (error) { console.error("[admin] toggle admin failed", error); return { error: "The account was not changed. Try again." }; }
  invalidateSessionCache(id);
  revalidatePath("/admin");
  return { ok: nextStatus === "SUSPENDED" ? `${target.fullName} is disabled and signed out.` : `${target.fullName} can sign in again.` };
}

/* ---------------------------------------------------------------------------
 * Categories. Labels, order, and active state only. The key is fixed to the
 * listing_category enum value, so old listings are never broken.
 * ------------------------------------------------------------------------ */

function categoryKeyLabel(key: string): string { const map: Record<string,string> = { ELECTRONICS: "Electronics", BOOKS: "Books", FASHION: "Fashion", HOME_LIVING: "Home & Living", CAMPUS_ESSENTIALS: "Campus Essentials", SERVICES: "Services" }; return map[key] ?? key; }

function cleanCategoryLabel(raw: string): string { return raw.trim().replace(/\s+/g, " ").slice(0, 60); }

export async function updateCategoryAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("categories");
  if (!actor) return { error: "You do not have permission to manage categories." };
  const keyRaw = String(formData.get("key") || "").trim().toUpperCase();
  const label = cleanCategoryLabel(String(formData.get("label") || ""));
  const sortRaw = Number(String(formData.get("sortOrder") || "").trim());
  const isActive = String(formData.get("isActive") || "") === "true";
  if (!keyRaw) return { error: "Choose a category first." };
  if (!(await isKnownCategory(keyRaw))) return { error: "That category does not exist." };
  if (label.length < 2) return { error: "Write a category name of at least 2 characters." };
  if (!Number.isInteger(sortRaw) || sortRaw < 0 || sortRaw > 9999) return { error: "Write a sort order between 0 and 9999." };
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      const existing = await tx.select({ id: categories.id }).from(categories).where(eq(categories.key, keyRaw)).limit(1);
      if (existing[0]) {
        await tx.update(categories).set({ label, sortOrder: sortRaw, isActive, updatedAt: now }).where(eq(categories.key, keyRaw));
      } else {
        await tx.insert(categories).values({ id: newId(), key: keyRaw, label, sortOrder: sortRaw, isActive, createdAt: now, updatedAt: now });
      }
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Update category", targetType: "category", targetId: keyRaw, meta: { key: keyRaw, label, sortOrder: sortRaw, isActive } });
    });
  } catch (error) { console.error("[admin] update category failed", error); return { error: "The category was not saved. Try again." }; }
  revalidateTag(CACHE_TAGS.categories);
  revalidatePath("/admin"); revalidatePath("/");
  return { ok: `Category “${label}” saved.` };
}

export async function toggleCategoryActiveAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("categories");
  if (!actor) return { error: "You do not have permission to manage categories." };
  const keyRaw = String(formData.get("key") || "").trim().toUpperCase();
  if (!keyRaw || !(await isKnownCategory(keyRaw))) return { error: "That category does not exist." };
  const rows = await db.select().from(categories).where(eq(categories.key, keyRaw)).limit(1); const current = rows[0];
  const label = current?.label ?? categoryKeyLabel(keyRaw);
  const nextActive = current ? !current.isActive : false;
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      if (current) await tx.update(categories).set({ isActive: nextActive, updatedAt: now }).where(eq(categories.key, keyRaw));
      else await tx.insert(categories).values({ id: newId(), key: keyRaw, label, sortOrder: 100, isActive: nextActive, createdAt: now, updatedAt: now });
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: nextActive ? "Show category" : "Hide category", targetType: "category", targetId: keyRaw, meta: { key: keyRaw, label, isActive: nextActive } });
    });
  } catch (error) { console.error("[admin] toggle category failed", error); return { error: "The category was not changed. Try again." }; }
  revalidateTag(CACHE_TAGS.categories);
  revalidatePath("/admin"); revalidatePath("/");
  return { ok: nextActive ? `“${label}” is shown on the marketplace.` : `“${label}” is hidden for new listings.` };
}


/* ---------------------------------------------------------------------------
 * Create category (CMS). The key is made from the label: upper case, spaces
 * to underscores, letters/numbers/underscores only, max 40 characters.
 * The key must not already exist.
 * ------------------------------------------------------------------------ */

const CATEGORY_KEY_RE = /^[A-Z][A-Z0-9_]{1,39}$/;

export async function createCategoryAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("categories");
  if (!actor) return { error: "You do not have permission to manage categories." };
  const label = cleanCategoryLabel(String(formData.get("label") || ""));
  const sortRaw = Number(String(formData.get("sortOrder") || "100").trim());
  const isActive = String(formData.get("isActive") || "true") === "true";
  if (label.length < 2) return { error: "Write a category name of at least 2 characters." };
  const keyRaw = categoryKeyFromLabel(label);
  if (!CATEGORY_KEY_RE.test(keyRaw)) return { error: "That name cannot be used as a category key. Use letters and numbers only." };
  if (!Number.isInteger(sortRaw) || sortRaw < 0 || sortRaw > 9999) return { error: "Write a sort order between 0 and 9999." };
  if (await isKnownCategory(keyRaw)) return { error: `A category with key ${keyRaw} already exists.` };
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(categories).values({ id: newId(), key: keyRaw, label, sortOrder: sortRaw, isActive, createdAt: now, updatedAt: now });
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Create category", targetType: "category", targetId: keyRaw, meta: { key: keyRaw, label, sortOrder: sortRaw, isActive } });
    });
  } catch (error) { console.error("[admin] create category failed", error); return { error: "The category was not created. Try again." }; }
  revalidateTag(CACHE_TAGS.categories);
  revalidatePath("/admin"); revalidatePath("/"); revalidatePath("/sell");
  return { ok: `Category "${label}" created (key ${keyRaw}). ${isActive ? "It is shown now." : "It is hidden until you show it."}` };
}

/* ---------------------------------------------------------------------------
 * Edit a seller shop from the admin panel (CMS). Same fields and limits as
 * the seller's own shop form. The seller is notified. Admin accounts and
 * the acting admin's own account are protected.
 * ------------------------------------------------------------------------ */

export async function updateSellerShopAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("shops");
  if (!actor) return { error: "You do not have permission to manage shops." };
  const userId = String(formData.get("userId") || "").trim();
  const shopName = String(formData.get("shopName") || "").trim().slice(0, 80);
  const bio = String(formData.get("bio") || "").trim().slice(0, 500);
  const shopLocation = String(formData.get("shopLocation") || "").trim().slice(0, 160);
  const openHours = String(formData.get("openHours") || "").trim().slice(0, 120);
  if (!userId) return { error: "Choose a seller shop first." };
  if (userId === actor.id) return { error: "You cannot edit your own shop here." };
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const target = rows[0];
  if (!target) return { error: "That seller account no longer exists." };
  if (target.role === "ADMIN" || target.adminRole) return { error: "Admin accounts have no seller shop to edit." };
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set({
        shopName: shopName || null,
        bio: bio || null,
        shopLocation: shopLocation || null,
        openHours: openHours || null,
        updatedAt: now,
      }).where(eq(users.id, userId));
      await tx.insert(notifications).values({
        id: newId(), userId, type: "SYSTEM",
        title: "Your shop was updated by Kampivo",
        body: "An admin updated your shop details. Check your shop page and change anything you need in Settings.",
        link: "/account/settings",
      });
      await tx.insert(adminAuditLog).values({
        id: newId(), actorId: actor.id, action: "Update seller shop", targetType: "user", targetId: userId,
        meta: { shopName: shopName || null, shopLocation: shopLocation || null, openHours: openHours || null, bioLength: bio.length },
      });
    });
  } catch (error) { console.error("[admin] update seller shop failed", error); return { error: "The shop was not saved. Try again." }; }
  revalidatePath("/admin");
  revalidatePath(`/shop/${userId}`);
  revalidatePath("/dashboard");
  return { ok: `Shop for ${target.fullName} saved. Buyers see the new details on the shop page.` };
}

export async function createUniversityAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("universities");
  if (!actor) return { error: "You do not have permission to add universities." };
  const name = String(formData.get("name") || "").trim().slice(0, 80);
  const institution = String(formData.get("institution") || "").trim().slice(0, 160);
  const city = String(formData.get("city") || "").trim().slice(0, 80);
  const state = String(formData.get("state") || "").trim().slice(0, 80);
  const isActive = String(formData.get("isActive") || "") === "true";
  if (name.length < 2) return { error: "Write the short name, for example RSU." };
  if (institution.length < 5) return { error: "Write the full institution name." };
  if (!city || !state) return { error: "Write the city and state." };
  const slug = slugify(name);
  if (!slug) return { error: "The short name is not valid. Use letters and numbers only." };
  const existing = await db.select({ id: campuses.id }).from(campuses).where(eq(campuses.slug, slug)).limit(1);
  if (existing[0]) return { error: "A university with that short name already exists." };
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(campuses).values({ id, name, slug, institution, city, state, isActive });
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Add university", targetType: "campus", targetId: id, meta: { name, institution, city, state, isActive } });
    });
  } catch (error) { console.error("[admin] create university failed", error); return { error: "The university was not added. Try again." }; }
  revalidateTag(CACHE_TAGS.campuses);
  revalidatePath("/admin"); revalidatePath("/"); revalidatePath("/account");
  return { ok: `University ${name} added. ${isActive ? "It is open now." : "It is closed until you open it."}` };
}

export async function updateUniversityAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("universities");
  if (!actor) return { error: "You do not have permission to edit universities." };
  const id = String(formData.get("id") || "").trim();
  const name = String(formData.get("name") || "").trim().slice(0, 80);
  const institution = String(formData.get("institution") || "").trim().slice(0, 160);
  const city = String(formData.get("city") || "").trim().slice(0, 80);
  const state = String(formData.get("state") || "").trim().slice(0, 80);
  if (!id) return { error: "Choose a university first." };
  if (name.length < 2 || institution.length < 5 || !city || !state) return { error: "Fill in name, institution, city and state." };
  const rows = await db.select().from(campuses).where(eq(campuses.id, id)).limit(1);
  if (!rows[0]) return { error: "That university no longer exists." };
  try {
    await db.transaction(async (tx) => {
      await tx.update(campuses).set({ name, institution, city, state }).where(eq(campuses.id, id));
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Update university", targetType: "campus", targetId: id, meta: { name, institution, city, state } });
    });
  } catch (error) { console.error("[admin] update university failed", error); return { error: "The university was not saved. Try again." }; }
  revalidateTag(CACHE_TAGS.campuses);
  revalidatePath("/admin"); revalidatePath("/"); revalidatePath("/account");
  return { ok: `University ${name} saved.` };
}

export async function toggleUniversityActiveAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("universities");
  if (!actor) return { error: "You do not have permission to open or close universities." };
  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose a university first." };
  const rows = await db.select().from(campuses).where(eq(campuses.id, id)).limit(1);
  const current = rows[0];
  if (!current) return { error: "That university no longer exists." };
  const nextActive = !current.isActive;
  try {
    await db.transaction(async (tx) => {
      await tx.update(campuses).set({ isActive: nextActive }).where(eq(campuses.id, id));
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: nextActive ? "Open university" : "Close university", targetType: "campus", targetId: id, meta: { name: current.name, isActive: nextActive } });
    });
  } catch (error) { console.error("[admin] toggle university failed", error); return { error: "The university was not changed. Try again." }; }
  revalidateTag(CACHE_TAGS.campuses);
  revalidatePath("/admin"); revalidatePath("/"); revalidatePath("/account");
  return { ok: nextActive ? `${current.name} is open. Students can now join and see listings there.` : `${current.name} is closed. New students cannot join there. Old listings stay.` };
}

export async function warnSellerAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("users");
  if (!actor) return { error: "You do not have permission to warn sellers." };
  const userId = String(formData.get("userId") || "").trim();
  const listingIdRaw = String(formData.get("listingId") || "").trim();
  const reason = String(formData.get("reason") || "").trim().slice(0, 500);
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!userId) return { error: "Choose a seller first." };
  if (reason.length < 10) return { error: "Write a warning reason of at least 10 characters." };
  const rows = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.id, userId)).limit(1);
  const target = rows[0];
  if (!target) return { error: "That account no longer exists." };
  try {
    await db.transaction(async (tx) => {
      await tx.insert(sellerWarnings).values({ id: newId(), userId, listingId: listingIdRaw || null, issuedById: actor.id, reason, note: note || null });
      await tx.insert(notifications).values({ id: newId(), userId, type: "MODERATION", title: "You received a warning", body: reason, link: "/dashboard" });
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Warn seller", targetType: "user", targetId: userId, meta: { reason, note: note || null, listingId: listingIdRaw || null } });
    });
  } catch (error) { console.error("[admin] warn seller failed", error); return { error: "The warning was not saved. Try again." }; }
  revalidatePath("/admin");
  return { ok: `Warning sent to ${target.fullName}.` };
}

/* ---------------------------------------------------------------------------
 * Delete a user account from the Users list. The admin does not wait for the
 * student to send a request. The cleanup is the same as an approved request:
 * live listings are removed, files go, the email, phone and Student ID stay
 * blocked for 30 days, and the audit log keeps the record. Admin accounts,
 * other admins and your own account are protected.
 * ------------------------------------------------------------------------ */

export async function deleteUserAccountAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("users");
  if (!admin) return { error: "You do not have permission to delete accounts." };

  const id = String(formData.get("id") || "").trim();
  const reason = String(formData.get("reason") || "").trim().slice(0, 500);
  if (!id) return { error: "Choose an account first." };
  if (id === admin.id) return { error: "You cannot delete your own account here." };
  if (reason.length < 10) {
    return { error: "Write a reason of at least 10 characters. It goes to the audit log." };
  }

  const now = new Date();
  const blockedUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const removedKeys: string[] = [];
  let deletedName = "";
  let deletedEmail = "";

  try {
    await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          role: users.role,
          adminRole: users.adminRole,
          studentIdNumber: users.studentIdNumber,
          avatarKey: users.avatarKey,
        })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      const target = rows[0];
      if (!target) throw new Error("ACCOUNT_GONE");
      if (target.role === "ADMIN" || target.adminRole) throw new Error("ADMIN_ACCOUNT");

      // Block reuse of the same details for 30 days before the row goes.
      await blockDeletedDetails(tx, target.email, target.phone, target.studentIdNumber, blockedUntil);

      // Live listings go first. The user delete then cascades to images,
      // chats, notifications, warnings and any open deletion request.
      await tx
        .update(listings)
        .set({ status: "REMOVED", updatedAt: now })
        .where(
          and(
            eq(listings.sellerId, target.id),
            inArray(listings.status, [...SELLER_LISTING_STATUSES]),
          ),
        );

      const imageRows = await tx
        .select({ objectKey: listingImages.objectKey })
        .from(listingImages)
        .innerJoin(listings, eq(listingImages.listingId, listings.id))
        .where(eq(listings.sellerId, target.id));
      removedKeys.push(...imageRows.map((r) => r.objectKey));
      const docRows = await tx
        .select({ documentKey: studentVerifications.documentKey })
        .from(studentVerifications)
        .where(eq(studentVerifications.userId, target.id));
      removedKeys.push(...docRows.map((r) => r.documentKey));
      if (target.avatarKey) removedKeys.push(target.avatarKey);

      // The audit row goes in before the delete, so the record survives.
      await tx.insert(adminAuditLog).values({
        id: newId(),
        actorId: admin.id,
        action: "Delete user account",
        targetType: "user",
        targetId: target.id,
        meta: {
          email: target.email,
          fullName: target.fullName,
          phone: target.phone,
          studentIdNumber: target.studentIdNumber,
          blockedUntil: blockedUntil.toISOString(),
          reason,
        },
      });

      await tx.delete(users).where(eq(users.id, target.id));
      deletedName = target.fullName;
      deletedEmail = target.email;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ACCOUNT_GONE") return { error: "That account no longer exists." };
    if (message === "ADMIN_ACCOUNT") {
      return { error: "Admin accounts cannot be deleted here. Use the Admins section." };
    }
    console.error("[admin] delete user failed", error);
    return { error: "The account was not deleted. Try again." };
  }

  // Files go after the transaction commits. A missing file is fine.
  for (const key of removedKeys) {
    await deleteObject(key);
  }
  // The account and its sessions are gone. Drop any short session cache now.
  invalidateSessionCache();

  // Tell the person. This is skipped and logged when mail is not set up,
  // so the account is still deleted.
  if (deletedEmail) {
    await sendAccountDeletedEmail({ to: deletedEmail, fullName: deletedName });
  }

  revalidatePath("/admin");
  revalidatePath("/");
  return {
    ok: `${deletedName} and their data were removed. The email, phone and Student ID stay blocked for 30 days.`,
  };
}

export async function bulkReviewListingsAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("listings");
  if (!actor) return { error: "You do not have permission to review listings." };
  const decision = String(formData.get("decision") || "").toUpperCase();
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  const ids = formData.getAll("ids").map((v) => String(v).trim()).filter(Boolean).slice(0, 50);
  if (decision !== "APPROVED" && decision !== "REJECTED") return { error: "Choose approve or reject." };
  if (ids.length === 0) return { error: "Select at least one listing first." };
  if (decision === "REJECTED" && note.length < 10) return { error: "Write a note of at least 10 characters for a bulk reject." };
  const nextStatus = decision === "APPROVED" ? "ACTIVE" : "REJECTED";
  const now = new Date();
  let changed = 0;
  let approvedIds: string[] = [];
  if (decision === "APPROVED") {
    const imageRows = await db
      .select({ objectKey: listingImages.objectKey })
      .from(listingImages)
      .where(inArray(listingImages.listingId, ids));
    const blocked = await scanBlockReason(imageRows.map((row) => row.objectKey));
    if (blocked) return { error: blocked };
  }
  try {
    await db.transaction(async (tx) => {
      const rows = await tx.update(listings).set({ status: nextStatus, rejectionNote: decision === "REJECTED" ? note : null, reviewedById: actor.id, reviewedAt: now, updatedAt: now }).where(and(inArray(listings.id, ids), eq(listings.status, "PENDING"))).returning({ id: listings.id, title: listings.title, sellerId: listings.sellerId });
      changed = rows.length;
      approvedIds = rows.map((row) => row.id);
      for (const row of rows) {
        await tx.insert(notifications).values({ id: newId(), userId: row.sellerId, type: "MODERATION", title: decision === "APPROVED" ? "Listing approved" : "Listing needs changes", body: decision === "APPROVED" ? `\u201c${row.title}\u201d is now live.` : `\u201c${row.title}\u201d was not approved. ${note}`, link: "/dashboard#listings" });
      }
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: decision === "APPROVED" ? "Bulk approve listings" : "Bulk reject listings", targetType: "listing", targetId: ids.join(","), meta: { count: changed, note: note || null } });
    });
  } catch (error) { console.error("[admin] bulk review failed", error); return { error: "The bulk decision was not saved. Try again." }; }
  if (decision === "APPROVED") {
    for (const listingId of approvedIds) await notifySavedSearchesForListing(listingId);
  }
  revalidateTag(CACHE_TAGS.listingCounts);
  revalidatePath("/admin"); revalidatePath("/");
  return { ok: `${changed} listing${changed === 1 ? "" : "s"} ${decision === "APPROVED" ? "approved and live" : "rejected"}.` };
}

export async function sendAnnouncementAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("announcements");
  if (!actor) return { error: "You do not have permission to send announcements." };
  const title = String(formData.get("title") || "").trim().slice(0, 120);
  const body = String(formData.get("body") || "").trim().slice(0, 1000);
  const campusIdRaw = String(formData.get("campusId") || "").trim();
  if (title.length < 3) return { error: "Write an announcement title." };
  if (body.length < 10) return { error: "Write an announcement of at least 10 characters." };
  const campusId = campusIdRaw || null;
  if (campusId) {
    const rows = await db.select({ id: campuses.id }).from(campuses).where(eq(campuses.id, campusId)).limit(1);
    if (!rows[0]) return { error: "That university no longer exists." };
  }
  const id = newId();
  let recipients = 0;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(announcements).values({ id, title, body, campusId, createdById: actor.id });
      const targets = campusId
        ? await tx.select({ id: users.id }).from(users).where(and(eq(users.campusId, campusId), ne(users.role, "ADMIN"), eq(users.status, "ACTIVE")))
        : await tx.select({ id: users.id }).from(users).where(and(ne(users.role, "ADMIN"), eq(users.status, "ACTIVE")));
      recipients = targets.length;
      for (const t of targets) {
        await tx.insert(notifications).values({ id: newId(), userId: t.id, type: "SYSTEM", title, body: body.slice(0, 280), link: "/notifications" });
      }
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Send announcement", targetType: "announcement", targetId: id, meta: { title, campusId, recipients } });
    });
  } catch (error) { console.error("[admin] announcement failed", error); return { error: "The announcement was not sent. Try again." }; }
  revalidatePath("/admin"); revalidatePath("/notifications");
  return { ok: `Announcement sent to ${recipients} student${recipients === 1 ? "" : "s"}.` };
}

export async function updateAppSettingsAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const actor = await adminFor("settings");
  if (!actor) return { error: "Only a super admin can change settings." };
  const siteAnnouncement = String(formData.get("siteAnnouncement") || "").trim().slice(0, 300);
  const registrationOpen = String(formData.get("registrationOpen") || "") === "true";
  const daysRaw = Number(String(formData.get("defaultExpiryDays") || "").trim());
  if (!Number.isInteger(daysRaw) || daysRaw < 1 || daysRaw > 365) return { error: "Listing expiry must be between 1 and 365 days." };
  try {
    await db.transaction(async (tx) => {
      await setAppSetting("site_announcement", siteAnnouncement);
      await setAppSetting("registration_open", registrationOpen ? "true" : "false");
      await setAppSetting("default_listing_expiry_days", String(daysRaw));
      await tx.insert(adminAuditLog).values({ id: newId(), actorId: actor.id, action: "Update app settings", targetType: "setting", targetId: "app", meta: { siteAnnouncement: siteAnnouncement || null, registrationOpen, defaultExpiryDays: daysRaw } });
    });
  } catch (error) { console.error("[admin] settings failed", error); return { error: "The settings were not saved. Try again." }; }
  revalidateTag(CACHE_TAGS.settings);
  revalidatePath("/admin"); revalidatePath("/", "layout");
  return { ok: "Settings saved." };
}



/* ---------------------------------------------------------------------------
 * Account deletion requests. A student sends a request in settings. A
 * SUPER_ADMIN or SUPPORT admin approves or rejects it here. On approval the
 * account and its data are removed in one transaction, the person's
 * email, phone and Student ID number stay blocked for 30 days, and the
 * decision goes to the audit log. An admin row is never removed here.
 * ------------------------------------------------------------------------ */

export type DeletionDecisionState = { ok?: string; error?: string };

/** Active listings of this seller get REMOVED first, so nothing dangles. */
const SELLER_LISTING_STATUSES = ["ACTIVE", "PENDING", "PAUSED"] as const;

export async function decideDeletionAction(
  _prev: DeletionDecisionState,
  formData: FormData,
): Promise<DeletionDecisionState> {
  const admin = await adminFor("deletions");
  if (!admin) return { error: "You do not have permission to handle deletions." };

  const id = String(formData.get("id") || "").trim();
  const decision = String(formData.get("decision") || "").trim().toUpperCase();
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!id) return { error: "Choose a deletion request first." };
  if (decision !== "APPROVED" && decision !== "REJECTED") {
    return { error: "Choose approve or reject." };
  }
  if (decision === "REJECTED" && note.length < 10) {
    return { error: "Write at least 10 characters so the student knows why." };
  }

  const now = new Date();
  const blockedUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  let removedKeys: string[] = [];
  let accountEmail = "";

  try {
    await db.transaction(async (tx) => {
      const decided = await tx
        .update(deletionRequests)
        .set({
          status: decision,
          reviewedById: admin.id,
          reviewNote: note || null,
          reviewedAt: now,
        })
        .where(and(eq(deletionRequests.id, id), eq(deletionRequests.status, "PENDING")))
        .returning({ userId: deletionRequests.userId });
      const row = decided[0];
      if (!row) throw new Error("ALREADY_DECIDED");

      const userRows = await tx
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          role: users.role,
          adminRole: users.adminRole,
          studentIdNumber: users.studentIdNumber,
          avatarKey: users.avatarKey,
        })
        .from(users)
        .where(eq(users.id, row.userId))
        .limit(1);
      const target = userRows[0];
      if (!target) throw new Error("ACCOUNT_GONE");
      if (target.role === "ADMIN" || target.adminRole) {
        throw new Error("ADMIN_ACCOUNT");
      }
      if (target.id === admin.id) throw new Error("SELF");

      if (decision === "APPROVED") {
        accountEmail = target.email;
        // Block reuse of the same details for 30 days before the row goes.
        await blockDeletedDetails(tx, target.email, target.phone, target.studentIdNumber, blockedUntil);

        // Remove the seller's live listings first. The user row delete then
        // cascades to their images, chats, notifications and other rows.
        await tx
          .update(listings)
          .set({ status: "REMOVED", updatedAt: now })
          .where(
            and(
              eq(listings.sellerId, target.id),
              inArray(listings.status, [...SELLER_LISTING_STATUSES]),
            ),
          );

        const imageRows = await tx
          .select({ objectKey: listingImages.objectKey })
          .from(listingImages)
          .innerJoin(listings, eq(listingImages.listingId, listings.id))
          .where(eq(listings.sellerId, target.id));
        removedKeys = imageRows.map((r) => r.objectKey);
        const docRows = await tx
          .select({ documentKey: studentVerifications.documentKey })
          .from(studentVerifications)
          .where(eq(studentVerifications.userId, target.id));
        removedKeys = [...removedKeys, ...docRows.map((r) => r.documentKey)];
        if (target.avatarKey) removedKeys.push(target.avatarKey);

        // The audit row goes in before the user delete, so the record of the
        // decision survives even though the account does not. Its target and
        // meta keep the details (email, name, campus, timestamps).
        await tx.insert(adminAuditLog).values({
          id: newId(),
          actorId: admin.id,
          action: "Approve account deletion",
          targetType: "user",
          targetId: target.id,
          meta: {
            email: target.email,
            fullName: target.fullName,
            phone: target.phone,
            studentIdNumber: target.studentIdNumber,
            blockedUntil: blockedUntil.toISOString(),
            note: note || null,
          },
        });

        await tx.delete(users).where(eq(users.id, target.id));
      } else {
        await tx.insert(adminAuditLog).values({
          id: newId(),
          actorId: admin.id,
          action: "Reject account deletion",
          targetType: "user",
          targetId: target.id,
          meta: { email: target.email, fullName: target.fullName, note: note || null },
        });
        await tx.insert(notifications).values({
          id: newId(),
          userId: target.id,
          type: "SYSTEM",
          title: "Deletion request not approved",
          body: note || "Your deletion request was reviewed. Contact support if you still want to delete your account.",
          link: "/account/settings",
        });
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ALREADY_DECIDED") {
      return { error: "Another admin already decided this request. Reload the page." };
    }
    if (message === "ACCOUNT_GONE") {
      return { error: "That account no longer exists." };
    }
    if (message === "ADMIN_ACCOUNT") {
      return { error: "Admin accounts cannot be deleted from this section." };
    }
    if (message === "SELF") {
      return { error: "You cannot decide your own deletion request here." };
    }
    console.error("[admin] deletion decision failed", error);
    return { error: "The decision was not saved. Try again." };
  }

  // Files go after the transaction commits. A missing file is fine.
  for (const key of removedKeys) {
    await deleteObject(key);
  }
  if (decision === "APPROVED") invalidateSessionCache();
  void accountEmail;
  void blockedDetails;
  void normalizeStudentId;

  revalidatePath("/admin");
  revalidatePath("/");
  return {
    ok:
      decision === "APPROVED"
        ? "Account deleted. The email, phone and Student ID stay blocked for 30 days."
        : "Deletion request rejected. The student was told.",
  };
}

/* ---------------------------------------------------------------------------
 * Sign-ins. A moderator can see every live session and end one that looks
 * wrong. Every end is written to the audit log.
 * ------------------------------------------------------------------------ */

/**
 * A moderator must not sign an admin out. Only a super admin may end the
 * sign-ins of another admin account, so a lower role cannot lock the owner
 * out of the panel.
 */
async function cannotEndAdminSession(actor: SessionUser, targetUserId: string): Promise<string | null> {
  if (actor.adminRole === "SUPER_ADMIN") return null;
  const rows = await db
    .select({ role: users.role, adminRole: users.adminRole })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  const target = rows[0];
  if (target && (target.role === "ADMIN" || target.adminRole)) {
    return "Only a super admin can end the sign-ins of an admin account.";
  }
  return null;
}

export async function revokeSessionAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("sessions");
  if (!admin) return { error: "You do not have permission to end sign-ins." };

  const id = String(formData.get("id") || "").trim();
  if (!id) return { error: "Choose a sign-in first." };

  try {
    const rows = await db
      .select({ id: sessions.id, userId: sessions.userId, userAgent: sessions.userAgent })
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) return { error: "That sign-in has already ended." };

    const blocked = await cannotEndAdminSession(admin, row.userId);
    if (blocked) return { error: blocked };

    await db.delete(sessions).where(eq(sessions.id, id));
    invalidateSessionCache(row.userId);
    await db.insert(adminAuditLog).values({
      id: newId(),
      actorId: admin.id,
      action: "End sign-in",
      targetType: "session",
      targetId: id,
      meta: { userId: row.userId, userAgent: row.userAgent?.slice(0, 120) ?? null },
    });
  } catch (error) {
    console.error("[admin] revoke session failed", error);
    return { error: "The sign-in was not ended. Try again." };
  }

  revalidatePath("/admin");
  return { ok: "The sign-in ended. That device is signed out." };
}

export async function revokeUserSessionsAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("sessions");
  if (!admin) return { error: "You do not have permission to end sign-ins." };

  const userId = String(formData.get("userId") || "").trim();
  if (!userId) return { error: "Choose an account first." };
  if (userId === admin.id) {
    return { error: "This is your own account. Use Sign out in the account menu." };
  }

  const blocked = await cannotEndAdminSession(admin, userId);
  if (blocked) return { error: blocked };

  try {
    const removed = await db
      .delete(sessions)
      .where(eq(sessions.userId, userId))
      .returning({ id: sessions.id });
    invalidateSessionCache(userId);
    await db.insert(adminAuditLog).values({
      id: newId(),
      actorId: admin.id,
      action: "End all sign-ins",
      targetType: "user",
      targetId: userId,
      meta: { sessionsEnded: removed.length },
    });
    revalidatePath("/admin");
    return {
      ok:
        removed.length === 0
          ? "That account had no live sign-in."
          : `${removed.length} sign-in${removed.length === 1 ? "" : "s"} ended. The person must sign in again.`,
    };
  } catch (error) {
    console.error("[admin] revoke user sessions failed", error);
    return { error: "The sign-ins were not ended. Try again." };
  }
}

/* ---------------------------------------------------------------------------
 * Attempt limits. The table is small because finished rows are removed by
 * the daily job; this button clears them now.
 * ------------------------------------------------------------------------ */

export async function clearFinishedRateLimitsAction(
  _prev: AdminActionState,
  _formData: FormData,
): Promise<AdminActionState> {
  const admin = await adminFor("limits");
  if (!admin) return { error: "You do not have permission to clear attempt limits." };

  try {
    const removed = await db
      .delete(rateLimits)
      .where(lt(rateLimits.resetAt, new Date()))
      .returning({ key: rateLimits.key });
    await db.insert(adminAuditLog).values({
      id: newId(),
      actorId: admin.id,
      action: "Clear finished attempt limits",
      targetType: "rate_limit",
      targetId: null,
      meta: { rowsRemoved: removed.length },
    });
    revalidatePath("/admin");
    return {
      ok:
        removed.length === 0
          ? "No finished limit rows to clear."
          : `${removed.length} finished limit row${removed.length === 1 ? "" : "s"} removed.`,
    };
  } catch (error) {
    console.error("[admin] clear rate limits failed", error);
    return { error: "The limit rows were not cleared. Try again." };
  }
}
