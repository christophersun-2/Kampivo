import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "./db";
import { sessions, users, type User } from "@/src/db/schema";
import { hashToken, newSessionToken, newId } from "./crypto";
import { sendEmail } from "./email";

/**
 * In production the cookie name starts with __Host-. The browser then refuses
 * to accept it from a subdomain and requires Secure and Path=/, so a sibling
 * site cannot overwrite the session cookie.
 */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-kampivo_session" : "kampivo_session";
const SESSION_DAYS = 30;
/** An admin session is short, so a stolen cookie dies the same day. */
const ADMIN_SESSION_HOURS = 12;

/**
 * Short read cache for student sessions. It cuts the session lookup on every
 * page view. Admin sessions are never cached, so an admin role change or a
 * suspension takes effect at once. A student suspension clears the cache on
 * the same server and ends on other servers within 30 seconds.
 */
const SESSION_CACHE_TTL_MS = 30_000;
const SESSION_CACHE_MAX = 5_000;
type CachedSession = { user: SessionUser; until: number };
const globalForSession = globalThis as unknown as {
  __kampivoSessionCache?: Map<string, CachedSession>;
};
const sessionCache = globalForSession.__kampivoSessionCache ?? new Map<string, CachedSession>();
globalForSession.__kampivoSessionCache = sessionCache;

export function invalidateSessionCache(userId?: string, tokenHash?: string): void {
  if (!userId && !tokenHash) {
    sessionCache.clear();
    return;
  }
  if (tokenHash) sessionCache.delete(tokenHash);
  if (userId) {
    for (const [key, entry] of sessionCache) {
      if (entry.user.id === userId) sessionCache.delete(key);
    }
  }
}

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
  studentVerificationExpiresAt: users.studentVerificationExpiresAt,
  twoFactorEnabledAt: users.twoFactorEnabledAt,
  avatarKey: users.avatarKey,
  shopName: users.shopName,
  bio: users.bio,
  shopLocation: users.shopLocation,
  openHours: users.openHours,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} as const;

function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function createSession(userId: string, userAgent?: string | null, ip?: string | null) {
  const token = newSessionToken();
  // Rotate: any session cookie this browser already holds is ended first.
  const jar = await cookies();
  const oldToken = jar.get(SESSION_COOKIE)?.value;
  if (oldToken) {
    const oldHash = hashToken(oldToken);
    await db.delete(sessions).where(eq(sessions.tokenHash, oldHash));
    invalidateSessionCache(undefined, oldHash);
  }

  // Admin accounts get a 12-hour session instead of 30 days.
  const accountRows = await db
    .select({ adminRole: users.adminRole, email: users.email, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const account = accountRows[0];
  const lifetimeMs = account?.adminRole
    ? ADMIN_SESSION_HOURS * 60 * 60 * 1000
    : SESSION_DAYS * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + lifetimeMs);

  // A sign-in from a device this account has not used before sends a mail.
  // The check needs both the device text and the address, so a missing header
  // never makes a false "new device" mail.
  let newDevice = false;
  if (userAgent && ip) {
    const [known, earlier] = await Promise.all([
      db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.userAgent, userAgent),
            or(eq(sessions.ip, ip), isNull(sessions.ip)),
          ),
        )
        .limit(1),
      db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId)).limit(1),
    ]);
    newDevice = known.length === 0 && earlier.length > 0;
  }

  await db.insert(sessions).values({
    id: newId(),
    userId,
    tokenHash: hashToken(token),
    userAgent: userAgent ?? null,
    ip: ip ?? null,
    expiresAt,
  });

  jar.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));

  if (newDevice && account) {
    const when = new Date().toLocaleString("en-NG", { timeZone: "Africa/Lagos" });
    const device = (userAgent ?? "Unknown device").slice(0, 180);
    void sendEmail({
      to: account.email,
      subject: "New sign-in to your Kampivo account",
      text: [
        `Hello ${account.fullName.trim().split(/\s+/)[0] || "there"},`,
        "",
        "Your Kampivo account was used to sign in from a device we have not seen before.",
        "",
        `When: ${when} (Lagos time)`,
        `Device: ${device}`,
        `Address: ${ip}`,
        "",
        "If this was you, no action is needed.",
        "If this was not you, change your password now and contact Kampivo support.",
      ].join("\n"),
      html: `<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#14181a;max-width:560px"><h1 style="font-size:18px;margin:0 0 12px">New sign-in to Kampivo</h1><p>Your account was used to sign in from a device we have not seen before.</p><p><b>When:</b> ${when} (Lagos time)<br /><b>Device:</b> ${device.replace(/</g, "&lt;")}<br /><b>Address:</b> ${ip}</p><p>If this was you, no action is needed. If not, change your password now and contact Kampivo support.</p></div>`,
    });
  }
}

/**
 * Replace the current session token with a fresh one. Used after a two-step
 * sign-in step or a security change, so an old cookie value cannot be reused.
 */
export async function rotateSessionToken(): Promise<boolean> {
  const jar = await cookies();
  const oldToken = jar.get(SESSION_COOKIE)?.value;
  if (!oldToken) return false;
  const oldHash = hashToken(oldToken);
  const newToken = newSessionToken();
  const updated = await db
    .update(sessions)
    .set({ tokenHash: hashToken(newToken) })
    .where(eq(sessions.tokenHash, oldHash))
    .returning({ expiresAt: sessions.expiresAt });
  const row = updated[0];
  invalidateSessionCache(undefined, oldHash);
  if (!row) return false;
  jar.set(SESSION_COOKIE, newToken, sessionCookieOptions(row.expiresAt));
  return true;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const tokenHash = hashToken(token);
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    invalidateSessionCache(undefined, tokenHash);
  }
  jar.delete(SESSION_COOKIE);
}

/** Current signed-in user, or null. Cached per request, and briefly per server. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const cached = sessionCache.get(tokenHash);
  if (cached) {
    if (cached.until > Date.now()) return cached.user;
    sessionCache.delete(tokenHash);
  }

  const rows = await db
    .select({ ...SESSION_USER_COLUMNS, sessionExpiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row || row.status === "SUSPENDED") return null;
  const { sessionExpiresAt, ...user } = row;

  if (user.role !== "ADMIN") {
    const until = Math.min(Date.now() + SESSION_CACHE_TTL_MS, new Date(sessionExpiresAt).getTime());
    if (until > Date.now()) {
      if (sessionCache.size >= SESSION_CACHE_MAX) {
        const oldest = sessionCache.keys().next().value;
        if (oldest !== undefined) sessionCache.delete(oldest);
      }
      sessionCache.set(tokenHash, { user, until });
    }
  }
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
/**
 * True when an admin has passed two-step sign-in setup. The admin pages need
 * this as well as the role, because a password alone must not reach private
 * data. API routes check the same rule as the admin layout.
 */
export function twoFactorReady(user: SessionUser | null): boolean {
  return isAdmin(user) && !!user?.twoFactorEnabledAt;
}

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
  sessions: ["SUPER_ADMIN", "MODERATOR"],
  limits: ["SUPER_ADMIN", "MODERATOR"],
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
