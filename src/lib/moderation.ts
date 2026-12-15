/**
 * Text checks for the phrases that scammers use on a campus marketplace.
 *
 * The check only marks a listing for the moderator. It never blocks a post
 * and never removes a listing by itself. A person still decides.
 */

type Rule = { label: string; pattern: RegExp };

const RULES: Rule[] = [
  { label: "Pay before you see the item", pattern: /pay\s+(me\s+)?(before|first|up\s*front)/i },
  { label: "Full payment now", pattern: /full\s+payment\s+(now|first|before)/i },
  { label: "Bank transfer only", pattern: /(bank\s+)?transfer\s+only/i },
  { label: "No meet-up", pattern: /no\s+(meet\s*up|meeting|inspection|viewing)/i },
  { label: "WhatsApp or Telegram only", pattern: /(whats?app|telegram)\s+only/i },
  { label: "Off the app", pattern: /(outside|off)\s+(kampivo|the\s+app|this\s+site)/i },
  { label: "Gift card", pattern: /gift\s*card/i },
  { label: "Crypto payment", pattern: /\b(crypto|bitcoin|usdt|btc)\b/i },
  { label: "Money transfer service", pattern: /(western\s+union|moneygram|cash\s*app|paypal)/i },
  { label: "Urgent payment", pattern: /urgent(ly)?\s+(payment|transfer|pay)/i },
  { label: "Courier or agent delivery", pattern: /(courier|agent)\s+(will\s+)?(deliver|bring)/i },
  { label: "Phone number in the text", pattern: /(\+?234[\s-]?|0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}/ },
];

/** The labels of every rule the text matches. Empty means nothing was found. */
export function scamFlags(...texts: Array<string | null | undefined>): string[] {
  const text = texts.filter(Boolean).join("\n");
  if (!text.trim()) return [];
  return RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.label);
}

/** Store the labels in one text column. Null when the list is empty. */
export function riskFlagsText(flags: string[]): string | null {
  return flags.length ? flags.join(" | ") : null;
}

/** Read the stored labels back for a badge. */
export function parseRiskFlags(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
}
