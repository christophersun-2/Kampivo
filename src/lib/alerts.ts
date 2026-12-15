import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "./db";
import { users } from "@/src/db/schema";
import { isEmailConfigured, sendEmail } from "./email";
import { rateLimit } from "./rate-limit";

/**
 * Alerts for the people who run the site: the admins.
 *
 * Nothing here sends mail to a student or a buyer. A student only sees the
 * normal error message on the screen. An alert goes to every active admin,
 * plus any address in ALERT_EMAILS.
 *
 * The same alert is sent at most once per window, so a broken page that
 * fails 500 times sends one mail, not 500.
 */

const ALERT_WINDOW_MS = 60 * 60 * 1000;

type AlertInput = {
  /** A short fixed key, for example "error:/api/uploads". */
  key: string;
  subject: string;
  text: string;
  /** Repeat window in milliseconds. Default one hour. */
  windowMs?: number;
};

async function adminEmails(): Promise<string[]> {
  try {
    const rows = await db
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.role, "ADMIN"), isNotNull(users.adminRole), eq(users.status, "ACTIVE")));
    const extra = (process.env.ALERT_EMAILS || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return [...new Set([...rows.map((row) => row.email), ...extra])];
  } catch (error) {
    console.error("[alert] the admin list could not be read", error);
    return [];
  }
}

function alertHtml(text: string): string {
  const safe = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br />");
  return `<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#14181a;max-width:620px"><pre style="font-family:inherit;white-space:pre-wrap">${safe}</pre><p style="color:#5f6968;font-size:12px">Kampivo admin alert</p></div>`;
}

/**
 * Send one alert to the admins. Never throws: an alert problem must not
 * break the action that raised it.
 */
export async function alertAdmins(input: AlertInput): Promise<void> {
  try {
    const allowed = await rateLimit(`alert:${input.key}`, 1, input.windowMs ?? ALERT_WINDOW_MS);
    if (!allowed.ok) return;

    if (!isEmailConfigured()) {
      console.error(`[alert] ${input.subject}: RESEND_API_KEY or MAIL_FROM is not set. Alert not sent.`);
      return;
    }

    const recipients = await adminEmails();
    if (recipients.length === 0) {
      console.error("[alert] no admin email was found and ALERT_EMAILS is empty. Alert not sent.");
      return;
    }

    for (const to of recipients.slice(0, 20)) {
      await sendEmail({
        to,
        subject: `[Kampivo] ${input.subject}`,
        text: input.text,
        html: alertHtml(input.text),
      });
    }
  } catch (error) {
    console.error("[alert] could not send the alert", error);
  }
}

/** A high-risk admin action. The audit log keeps the record; this tells the team. */
export async function alertSensitiveAction(input: {
  action: string;
  actor: string;
  detail: string;
}): Promise<void> {
  await alertAdmins({
    key: `admin:${input.action}`,
    subject: `Admin action: ${input.action}`,
    text: [
      `Admin action: ${input.action}`,
      `By: ${input.actor}`,
      `When: ${new Date().toISOString()}`,
      "",
      input.detail,
      "",
      "Open the audit log in the admin panel for the full record.",
    ].join("\n"),
    windowMs: 5 * 60 * 1000,
  });
}
