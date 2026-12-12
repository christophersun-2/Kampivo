export const CATEGORY_LABELS = {
  ELECTRONICS: "Electronics",
  BOOKS: "Books",
  FASHION: "Fashion",
  HOME_LIVING: "Home & Living",
  CAMPUS_ESSENTIALS: "Campus Essentials",
  SERVICES: "Services",
} as const;

export const CONDITION_LABELS = {
  NEW: "New",
  LIKE_NEW: "Like New",
  GOOD: "Good",
  FAIR: "Fair",
} as const;

export const ORDER_STATUS_LABELS = {
  AWAITING_PAYMENT: "Awaiting payment",
  PAYMENT_HELD: "Payment held in escrow",
  SELLER_CONFIRMED: "Seller confirmed",
  READY_FOR_PICKUP: "Ready for pickup / dispatched",
  COMPLETED: "Completed",
  DISPUTED: "Disputed",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
} as const;

/** Category keys are plain text (see the categories table). The six built-in keys have labels above; admin-made keys use their own label. */
export type CategoryKey = string;
export type ConditionKey = keyof typeof CONDITION_LABELS;

export function isCategory(value: string): value is CategoryKey {
  return /^[A-Z][A-Z0-9_]{1,39}$/.test(value);
}

/** Built-in label for a category key, or the key itself when the admin made a new category. */
export function categoryLabelFor(key: string, labels?: Record<string, string>): string {
  return labels?.[key] ?? CATEGORY_LABELS[key as keyof typeof CATEGORY_LABELS] ?? key;
}

export function isCondition(value: string): value is ConditionKey {
  return Object.hasOwn(CONDITION_LABELS, value);
}

/** Escape LIKE wildcards so a search for "%" does not match every row. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** Prices are stored in kobo. */
export function formatNaira(kobo: number): string {
  return "₦" + (kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

export function nairaToKobo(input: string | number): number {
  const value = typeof input === "string" ? Number(input.replace(/,/g, "")) : input;
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100);
}
