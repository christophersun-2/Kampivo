import "server-only";
import { createHash } from "node:crypto";

/**
 * Check a password against a public list of passwords that attackers have
 * already used (the "Have I Been Pwned" range service). Only the first 5
 * characters of the SHA-1 hash are sent. The full password never leaves
 * the server. Any network or service failure allows the password, so a
 * service outage never blocks sign-up.
 */
export async function isLeakedPassword(password: string): Promise<boolean> {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return false;
    const body = await response.text();
    const wanted = suffix + ":";
    for (const line of body.split("\n")) {
      if (line.trimStart().toUpperCase().startsWith(wanted)) return true;
    }
    return false;
  } catch {
    return false;
  }
}
