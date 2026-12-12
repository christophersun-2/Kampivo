import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { and, eq, gt } from "drizzle-orm";
import { db } from "./db";
import { sessions, users, type User } from "@/src/db/schema";
import { hashToken, newSessionToken, newId } from "./crypto";

export const SESSION_COOKIE = "kampivo_session";
const SESSION_DAYS = 30;

/**
 * The user fields a signed-in page can see. The password hash and the
 * two-step secret are left out, so a secret never travels on a normal page
 * read. Code that really needs them asks for them in one extra query.
 */
export type SessionUser = Omit<User, "passwordHash" | "twoFactorSecret">;

const SESSION_USER_COLUMNS = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  phone: users.phone,
  role: users.role,
  status: users.status,
  adminRole: users.adminRole,
  campusId: users.campusId,
  studentIdNumber: users.studentIdNumber,
  studentVerifiedAt: users.studentVerifiedAt,
  twoFactorEnabledAt: users.twoFactorEnabledAt,
  avatarKey: users.avatarKey,
  shopName: users.shopName,
  bio: users.bio,
  shopLocation: users.shopLocation,
  openHours: users.openHours,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} as const;

export async function createSession(userId: string, userAgent?: string | null) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({
    id: newId(),
    userId,
    tokenHash: hashToken(token),
    userAgent: userAgent ?? null,
    expiresAt,
  });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }
  jar.delete(SESSION_COOKIE);
}

/** Current signed-in user, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const rows = await db
    .select(SESSION_USER_COLUMNS)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const user = rows[0] ?? null;
  if (!user || user.status === "SUSPENDED") return null;
  return user;
});

/**
 * The signed-in user's password hash and two-step secret. Only the few
 * actions that need them call this: change password, request deletion,
 * and the two-step sign-in actions. Cached per request.
 */
export const getCurrentUserSecrets = cache(async () => {
  const current = await getCurrentUser();
  if (!current) return null;
  const rows = await db
    .select({ passwordHash: users.passwordHash, twoFactorSecret: users.twoFactorSecret })
    .from(users)
    .where(eq(users.id, current.id))
    .limit(1);
  return rows[0] ?? null;
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

export function isAdmin(user: SessionUser | null): boolean {
  return !!user && user.role === "ADMIN" && !!user.adminRole;
}

/** Server-side role check. Admin tabs map to the roles allowed to use them. */
/** Only these admin roles may open private Student ID documents. */
export const VERIFICATION_DOC_ROLES = ["SUPER_ADMIN", "MODERATOR", "SUPPORT"] as const;

export function canViewVerificationDocs(user: SessionUser | null): boolean {
  if (!isAdmin(user) || !user?.adminRole) return false;
  return (VERIFICATION_DOC_ROLES as readonly string[]).includes(user.adminRole);
}

export const ADMIN_TAB_ROLES = {
  overview: ["SUPER_ADMIN", "MODERATOR", "DISPUTE_OFFICER", "FINANCE_ADMIN", "SUPPORT"],
  verifications: ["SUPER_ADMIN", "MODERATOR", "SUPPORT"],
  listings: ["SUPER_ADMIN", "MODERATOR"],
  reports: ["SUPER_ADMIN", "MODERATOR", "SUPPORT"],
  deletions: ["SUPER_ADMIN", "SUPPORT"],
  users: ["SUPER_ADMIN", "SUPPORT"],
  admins: ["SUPER_ADMIN"],
  categories: ["SUPER_ADMIN"],
  shops: ["SUPER_ADMIN", "MODERATOR", "SUPPORT"],
  universities: ["SUPER_ADMIN", "MODERATOR"],
  announcements: ["SUPER_ADMIN", "SUPPORT"],
  settings: ["SUPER_ADMIN"],
  audit: ["SUPER_ADMIN", "FINANCE_ADMIN", "DISPUTE_OFFICER"],
  diagnostics: ["SUPER_ADMIN"],
  security: ["SUPER_ADMIN", "MODERATOR", "DISPUTE_OFFICER", "FINANCE_ADMIN", "SUPPORT"],
} as const;

export type AdminTab = keyof typeof ADMIN_TAB_ROLES;

export function adminCan(user: SessionUser | null, tab: AdminTab): boolean {
  if (!isAdmin(user) || !user?.adminRole) return false;
  return (ADMIN_TAB_ROLES[tab] as readonly string[]).includes(user.adminRole);
}

export async function requireAdmin(tab: AdminTab = "overview"): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!adminCan(user, tab)) throw new Error("FORBIDDEN");
  return user as SessionUser;
}
