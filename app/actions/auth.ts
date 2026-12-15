"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/src/lib/db";
import { campuses, users } from "@/src/db/schema";
import { hashPassword, verifyPassword, newId } from "@/src/lib/crypto";
import { createSession, destroySession } from "@/src/lib/auth";
import { clearRateLimit, ipFromHeaders, rateLimit } from "@/src/lib/rate-limit";
import {
  clearTwoFactorChallenge,
  readTwoFactorChallenge,
  startTwoFactorChallenge,
  verifyTwoFactorCode,
} from "@/src/lib/two-factor";
import { getAppSettings } from "@/src/lib/settings";
import { BLOCKED_MESSAGE, isDetailBlocked, normalizeEmail, normalizePhone } from "@/src/lib/deletion";
import { isLeakedPassword } from "@/src/lib/password-check";

export type AuthState = { error?: string };

/** Compared against when the email does not exist, so a login takes the same time. */
const DUMMY_HASH = hashPassword("kampivo-placeholder-password");

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password: z.string().min(8, "Use at least 8 characters for your password.").max(200),
  phone: z
    .string()
    .trim()
    .regex(/^0\d{10}$/, "Enter a Nigerian phone number, for example 08031234567."),
  campusId: z.string().min(1, "Choose your campus."),
  role: z.enum(["BUYER", "SELLER", "BOTH"]),
});

async function clientKey(prefix: string, email: string): Promise<string> {
  const requestHeaders = await headers();
  return `${prefix}:${ipFromHeaders(requestHeaders)}:${email}`;
}

export async function registerAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = registerSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    phone: formData.get("phone"),
    campusId: formData.get("campusId"),
    role: formData.get("role") || "BOTH",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details and try again." };
  }

  const data = parsed.data;
  const appSettingsNow = await getAppSettings();
  if (!appSettingsNow.registrationOpen) {
    return { error: "Registration is closed right now. Please check back soon." };
  }
  // Two limits: one per address, one per email. The address header can be
  // faked, so the email limit still slows a run of sign-up attempts.
  const limitKey = await clientKey("register", data.email);
  const [byAddress, byEmail] = await Promise.all([
    rateLimit(limitKey, 5, 30 * 60 * 1000),
    rateLimit(`register-email:${data.email}`, 6, 30 * 60 * 1000),
  ]);
  if (!byAddress.ok || !byEmail.ok) {
    return { error: "Too many attempts. Wait a few minutes and try again." };
  }

  const campus = await db
    .select({ id: campuses.id })
    .from(campuses)
    .where(and(eq(campuses.id, data.campusId), eq(campuses.isActive, true)))
    .limit(1);
  if (!campus.length) {
    return { error: "Choose an open campus." };
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, data.email))
    .limit(1);
  if (existing.length) {
    return { error: "That email already has an account. Sign in instead." };
  }

  // A deleted account's email or phone stays blocked for 30 days.
  const blockedNow = await isDetailBlocked([
    { kind: "EMAIL", value: normalizeEmail(data.email) },
    { kind: "PHONE", value: normalizePhone(data.phone) },
  ]);
  if (blockedNow) {
    return { error: BLOCKED_MESSAGE };
  }

  // Refuse passwords attackers already use. The check fails open if the
  // outside service is down, so it never blocks a valid sign-up.
  if (await isLeakedPassword(data.password)) {
    return { error: "That password appears in known data breaches. Choose a different password." };
  }

  const id = newId();
  try {
    await db.insert(users).values({
      id,
      email: data.email,
      passwordHash: hashPassword(data.password),
      fullName: data.fullName,
      phone: data.phone,
      role: data.role,
      campusId: data.campusId,
    });
  } catch (error) {
    console.error("[register] insert failed", error);
    return { error: "The account could not be created. Try again." };
  }

  const registerHeaders = await headers();
  await createSession(id, registerHeaders.get("user-agent"), ipFromHeaders(registerHeaders));
  redirect(data.role === "BUYER" ? "/" : "/dashboard#verification");
}

export async function loginAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") || "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") || "").slice(0, 200);

  if (!email || !password) return { error: "Enter your email and password." };

  // Two limits, so a faked address header does not give unlimited guesses.
  const limitKey = await clientKey("login", email);
  const [byAddress, byEmail] = await Promise.all([
    rateLimit(limitKey, 8, 10 * 60 * 1000),
    rateLimit(`login-email:${email}`, 20, 15 * 60 * 1000),
  ]);
  if (!byAddress.ok || !byEmail.ok) {
    return { error: "Too many sign-in attempts. Wait a few minutes and try again." };
  }

  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const found = rows[0];

  if (!found) {
    verifyPassword(password, DUMMY_HASH);
    return { error: "Email or password is not correct." };
  }
  if (!verifyPassword(password, found.passwordHash)) {
    return { error: "Email or password is not correct." };
  }
  if (found.status === "SUSPENDED") {
    return { error: "This account is suspended. Contact support." };
  }

  await clearRateLimit(limitKey);

  // An admin with two-step sign-in on gets no session from the password alone.
  if (found.adminRole && found.twoFactorEnabledAt) {
    await startTwoFactorChallenge(found.id);
    redirect("/account/two-step");
  }

  const loginHeaders = await headers();
  await createSession(found.id, loginHeaders.get("user-agent"), ipFromHeaders(loginHeaders));
  redirect(found.adminRole ? "/admin" : "/dashboard");
}

/**
 * Second step of an admin sign-in. The password was already checked, and a
 * short-lived challenge cookie is present. This checks the 6-digit code and
 * only then creates the session.
 */
export async function verifyTwoFactorAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const challenge = await readTwoFactorChallenge();
  if (!challenge) {
    return { error: "Your sign-in has expired. Enter your email and password again." };
  }

  const allowed = await rateLimit(`2fa:${challenge.userId}`, 6, 10 * 60 * 1000);
  if (!allowed.ok) {
    return { error: "Too many wrong codes. Wait a few minutes and try again." };
  }

  const rows = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1);
  const user = rows[0];
  if (!user || !user.twoFactorEnabledAt || !user.twoFactorSecret) {
    await clearTwoFactorChallenge(challenge.id);
    return { error: "Two-step sign-in is not set up for this account. Sign in again." };
  }
  if (user.status === "SUSPENDED") {
    await clearTwoFactorChallenge(challenge.id);
    return { error: "This account is suspended. Contact support." };
  }

  if (!verifyTwoFactorCode(String(formData.get("code") || ""), user.twoFactorSecret)) {
    return { error: "That code is not correct. Check your app and try the new code." };
  }

  await clearTwoFactorChallenge(challenge.id);
  const twoStepHeaders = await headers();
  await createSession(user.id, twoStepHeaders.get("user-agent"), ipFromHeaders(twoStepHeaders));
  redirect(user.adminRole ? "/admin" : "/dashboard");
}

/** Leave the second step and start again from the password. */
export async function cancelTwoFactorAction(): Promise<void> {
  await clearTwoFactorChallenge();
  redirect("/account");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/");
}
