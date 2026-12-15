import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { generateSecret, generateURI, verifySync } from "otplib";
import { db } from "./db";
import { twoFactorChallenges } from "@/src/db/schema";
import { hashToken, newId, newSessionToken } from "./crypto";

/**
 * Admin two-step sign-in with a time-based code (TOTP).
 * The same 6-digit codes as Google Authenticator, Authy, 1Password and others.
 * A password alone never opens an admin session when two-step is on.
 */
export const TWO_FACTOR_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-kampivo_2fa" : "kampivo_2fa";
const CHALLENGE_MINUTES = 10;
const ISSUER = "Kampivo";

/** One extra 30-second step, so a slightly slow phone clock still works. */
const TOLERANCE_SECONDS = 30;

export function newTwoFactorSecret(): string {
  return generateSecret();
}

/** The otpauth:// link that a QR code carries. */
export function twoFactorUri(email: string, secret: string): string {
  return generateURI({ issuer: ISSUER, label: email, secret });
}

export function verifyTwoFactorCode(code: string, secret: string): boolean {
  const token = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(token)) return false;
  try {
    return verifySync({ secret, token, epochTolerance: TOLERANCE_SECONDS }).valid;
  } catch {
    return false;
  }
}

/** Start a sign-in challenge after the password was correct. */
export async function startTwoFactorChallenge(userId: string): Promise<void> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + CHALLENGE_MINUTES * 60 * 1000);

  await db.insert(twoFactorChallenges).values({
    id: newId(),
    userId,
    tokenHash: hashToken(token),
    expiresAt,
  });

  const jar = await cookies();
  jar.set(TWO_FACTOR_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export type TwoFactorChallenge = { id: string; userId: string; expiresAt: Date };

/** The pending challenge for this browser, or null. */
export async function readTwoFactorChallenge(): Promise<TwoFactorChallenge | null> {
  const jar = await cookies();
  const token = jar.get(TWO_FACTOR_COOKIE)?.value;
  if (!token) return null;

  const rows = await db
    .select({ id: twoFactorChallenges.id, userId: twoFactorChallenges.userId, expiresAt: twoFactorChallenges.expiresAt })
    .from(twoFactorChallenges)
    .where(eq(twoFactorChallenges.tokenHash, hashToken(token)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  if (row.expiresAt <= new Date()) {
    await db.delete(twoFactorChallenges).where(eq(twoFactorChallenges.id, row.id));
    return null;
  }
  return row;
}

export async function clearTwoFactorChallenge(challengeId?: string): Promise<void> {
  const jar = await cookies();
  const token = jar.get(TWO_FACTOR_COOKIE)?.value;
  jar.delete(TWO_FACTOR_COOKIE);
  if (challengeId) {
    await db.delete(twoFactorChallenges).where(eq(twoFactorChallenges.id, challengeId));
  } else if (token) {
    await db.delete(twoFactorChallenges).where(eq(twoFactorChallenges.tokenHash, hashToken(token)));
  }
}
