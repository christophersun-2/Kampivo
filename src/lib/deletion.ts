import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, gt, inArray } from "drizzle-orm";
import { db } from "./db";
import { blockedDetails } from "@/src/db/schema";
import { newId } from "./crypto";

/**
 * Details that must not be reused for 30 days after an approved deletion:
 * email, phone and Student ID number. Values are hashed with a secret from
 * the environment, so the raw values are not stored and cannot be matched
 * by anyone who does not hold the secret. If the secret is missing, a
 * fixed local fallback is used so sign-up never breaks.
 */

function secret(): string {
  const value = (process.env.AUTH_SECRET || "").trim();
  if (!value) {
    // A fixed fallback in production would let anyone who knows it compute
    // the hashes. Refuse instead, so no weak hash is ever written or checked.
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET is not set. The 30-day deletion block cannot run safely.");
    }
    return "kampivo-local-fallback-secret";
  }
  return value;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizePhone(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

export function normalizeStudentId(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export type BlockedKind = "EMAIL" | "PHONE" | "STUDENT_ID";

export function detailHash(kind: BlockedKind, normalizedValue: string): string {
  return createHmac("sha256", secret()).update(`${kind}:${normalizedValue}`).digest("hex");
}

type Detail = { kind: BlockedKind; value: string };

/** True when any given detail is blocked. Empty values are ignored. */
export async function isDetailBlocked(details: Detail[]): Promise<boolean> {
  const pairs = details
    .filter((d) => d.value.length > 0)
    .map((d) => ({ kind: d.kind, hash: detailHash(d.kind, d.value) }));
  if (pairs.length === 0) return false;
  const hashes = pairs.map((p) => p.hash);
  const rows = await db
    .select({ kind: blockedDetails.kind, valueHash: blockedDetails.valueHash })
    .from(blockedDetails)
    .where(
      and(
        inArray(blockedDetails.valueHash, hashes),
        gt(blockedDetails.blockedUntil, new Date()),
      ),
    );
  return rows.some((r) => pairs.some((p) => p.kind === r.kind && p.hash === r.valueHash));
}

/** Store the person's email, phone and Student ID as hashes for 30 days. */
export async function blockDeletedDetails(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  email: string,
  phone: string | null,
  studentId: string | null,
  until: Date,
): Promise<void> {
  const candidates: Detail[] = [
    { kind: "EMAIL", value: normalizeEmail(email) },
    ...(phone ? [{ kind: "PHONE" as const, value: normalizePhone(phone) }] : []),
    ...(studentId ? [{ kind: "STUDENT_ID" as const, value: normalizeStudentId(studentId) }] : []),
  ];
  for (const c of candidates) {
    if (!c.value) continue;
    await tx
      .insert(blockedDetails)
      .values({ id: newId(), kind: c.kind, valueHash: detailHash(c.kind, c.value), blockedUntil: until })
      .onConflictDoUpdate({
        target: [blockedDetails.kind, blockedDetails.valueHash],
        set: { blockedUntil: until },
      });
  }
}

/** Message shown when a blocked detail is reused too soon. */
export const BLOCKED_MESSAGE =
  "This email, phone number or Student ID was used on a deleted account. It cannot be used again for 30 days after deletion.";
