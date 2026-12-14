/**
 * Outgoing email.
 *
 * The app sends mail through Resend's HTTP API, so it needs no extra package.
 * When RESEND_API_KEY or MAIL_FROM is missing, the message is logged and
 * skipped. No user action fails because mail is not set up yet.
 */

type Mail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type MailResult = { sent: boolean; reason?: "not-configured" | "provider-error" | "network-error" };

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

/** Hide most of an address before it goes to a log. */
function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return "***";
  return `${name.slice(0, 2)}***@${domain}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendEmail(mail: Mail): Promise<MailResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;

  if (!key || !from) {
    console.info(
      `[email] skipped "${mail.subject}" to ${maskEmail(mail.to)}: RESEND_API_KEY or MAIL_FROM is not set.`,
    );
    return { sent: false, reason: "not-configured" };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(process.env.MAIL_REPLY_TO ? { reply_to: process.env.MAIL_REPLY_TO } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      console.error(`[email] provider returned ${response.status} for "${mail.subject}": ${detail}`);
      return { sent: false, reason: "provider-error" };
    }

    return { sent: true };
  } catch (error) {
    console.error(`[email] send failed for "${mail.subject}"`, error);
    return { sent: false, reason: "network-error" };
  }
}

/**
 * Tell a person that an admin deleted their account. This runs after the
 * database work commits, so a mail problem never blocks the deletion.
 */
export async function sendAccountDeletedEmail(input: {
  to: string;
  fullName: string;
}): Promise<MailResult> {
  const firstName = input.fullName.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const appUrl = process.env.APP_URL || "http://127.0.0.1:3100";

  const text = [
    `Hello ${firstName},`,
    "",
    "An administrator has deleted your Kampivo account.",
    "Your listings, photos, chats and Student ID document were removed.",
    "The email address, phone number and Student ID from this account stay blocked for 30 days.",
    "",
    "If you did not expect this, contact Kampivo support and tell us what happened.",
    "",
    `Kampivo · ${appUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#14181a;max-width:560px">
      <h1 style="font-size:18px;margin:0 0 12px">Your Kampivo account was deleted</h1>
      <p>Hello ${safeName},</p>
      <p>An administrator has deleted your Kampivo account. Your listings, photos, chats and Student ID document were removed.</p>
      <p>The email address, phone number and Student ID from this account stay blocked for 30 days.</p>
      <p>If you did not expect this, contact Kampivo support and tell us what happened.</p>
      <p style="margin-top:24px;color:#5f6968;font-size:12px">Kampivo · <a href="${escapeHtml(appUrl)}" style="color:#14523c">${escapeHtml(appUrl)}</a></p>
    </div>
  `.trim();

  return sendEmail({
    to: input.to,
    subject: "Your Kampivo account was deleted",
    text,
    html,
  });
}
