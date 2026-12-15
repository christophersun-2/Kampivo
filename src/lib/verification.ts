/**
 * Student ID verification is valid for one year. After that the seller sends
 * a fresh Student ID before they can post again. Old rows without an expiry
 * date get one year from the original verification date.
 */
export const VERIFICATION_VALID_MONTHS = 12;

export function verificationExpiryFrom(date: Date): Date {
  const next = new Date(date);
  next.setFullYear(next.getFullYear() + 1);
  return next;
}

export function verificationIsCurrent(
  verifiedAt: Date | string | null | undefined,
  expiresAt: Date | string | null | undefined,
): boolean {
  if (!verifiedAt) return false;
  const expires = expiresAt ? new Date(expiresAt) : verificationExpiryFrom(new Date(verifiedAt));
  return expires.getTime() > Date.now();
}

/** Days left before the yearly check ends, or null when not verified. */
export function verificationDaysLeft(
  verifiedAt: Date | string | null | undefined,
  expiresAt: Date | string | null | undefined,
): number | null {
  if (!verificationIsCurrent(verifiedAt, expiresAt)) return null;
  const expires = expiresAt ? new Date(expiresAt) : verificationExpiryFrom(new Date(verifiedAt as Date));
  return Math.max(0, Math.ceil((expires.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}
