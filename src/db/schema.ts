import {
  pgEnum,
  uuid,
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  index,
  uniqueIndex,
  jsonb,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/* ---------------------------------------------------------------------------
 * Enums
 * All money is stored as integer kobo (1 naira = 100 kobo).
 * ------------------------------------------------------------------------ */

export const userRoleEnum = pgEnum("user_role", ["BUYER", "SELLER", "BOTH", "ADMIN"]);
export const adminRoleEnum = pgEnum("admin_role", [
  "SUPER_ADMIN",
  "MODERATOR",
  "DISPUTE_OFFICER",
  "FINANCE_ADMIN",
  "SUPPORT",
]);
export const userStatusEnum = pgEnum("user_status", ["ACTIVE", "SUSPENDED"]);
export const verificationStatusEnum = pgEnum("verification_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);
export const listingStatusEnum = pgEnum("listing_status", ["PENDING", "ACTIVE", "PAUSED", "SOLD", "REMOVED", "REJECTED", "EXPIRED"]);
export const listingConditionEnum = pgEnum("listing_condition", ["NEW", "LIKE_NEW", "GOOD", "FAIR"]);
export const categoryEnum = pgEnum("listing_category", [
  "ELECTRONICS",
  "BOOKS",
  "FASHION",
  "HOME_LIVING",
  "CAMPUS_ESSENTIALS",
  "SERVICES",
]);
export const orderStatusEnum = pgEnum("order_status", [
  "AWAITING_PAYMENT",
  "PAYMENT_HELD",
  "SELLER_CONFIRMED",
  "READY_FOR_PICKUP",
  "COMPLETED",
  "DISPUTED",
  "REFUND_PENDING",
  "REFUNDED",
  "CANCELLED",
]);
export const paymentProviderEnum = pgEnum("payment_provider", [
  "MOCK",
  "PAYSTACK",
  "FLUTTERWAVE",
]);
export const transactionTypeEnum = pgEnum("transaction_type", [
  "CHARGE",
  "ESCROW_RELEASE",
  "REFUND",
  "PAYOUT",
]);
export const transactionStatusEnum = pgEnum("transaction_status", [
  "PENDING",
  "SUCCEEDED",
  "FAILED",
]);
export const payoutStatusEnum = pgEnum("payout_status", [
  "PENDING",
  "PROCESSING",
  "PAID",
  "FAILED",
]);
export const refundStatusEnum = pgEnum("refund_status", [
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
]);
export const disputeStatusEnum = pgEnum("dispute_status", [
  "OPEN",
  "UNDER_REVIEW",
  "RESOLVED_BUYER",
  "RESOLVED_SELLER",
]);
export const notificationTypeEnum = pgEnum("notification_type", [
  "ORDER",
  "VERIFICATION",
  "MODERATION",
  "SYSTEM",
]);
export const reportTargetTypeEnum = pgEnum("report_target_type", ["LISTING", "USER", "CONVERSATION"]);
export const reportStatusEnum = pgEnum("report_status", ["OPEN", "ACTIONED", "DISMISSED"]);

/* ---------------------------------------------------------------------------
 * Campuses — one row per campus/site. The app can be national from day one,
 * but only the campuses marked active appear to users.
 * ------------------------------------------------------------------------ */
export const campuses = pgTable(
  "campuses",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    institution: text("institution").notNull(),
    city: text("city").notNull(),
    state: text("state").notNull(),
    isActive: boolean("is_active").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("campuses_slug_idx").on(t.slug)],
);

/* ---------------------------------------------------------------------------
 * Users and sessions
 * ------------------------------------------------------------------------ */
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    role: userRoleEnum("role").notNull().default("BOTH"),
    status: userStatusEnum("status").notNull().default("ACTIVE"),
    adminRole: adminRoleEnum("admin_role"),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    studentIdNumber: text("student_id_number"),
    studentVerifiedAt: timestamp("student_verified_at", { withTimezone: true }),
    /** The yearly check must be repeated after this date. */
    studentVerificationExpiresAt: timestamp("student_verification_expires_at", { withTimezone: true }),
    /** TOTP secret for admin two-step sign-in. Set when setup starts. */
    twoFactorSecret: text("two_factor_secret"),
    /** Set only after the admin confirms a code. Sign-in then asks for a code. */
    twoFactorEnabledAt: timestamp("two_factor_enabled_at", { withTimezone: true }),
    avatarKey: text("avatar_key"),
    shopName: text("shop_name"),
    bio: text("bio"),
    shopLocation: text("shop_location"),
    openHours: text("open_hours"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email), index("users_campus_idx").on(t.campusId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sessions_token_idx").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/* ---------------------------------------------------------------------------
 * Two-step sign-in. A correct password starts a short challenge row and a
 * cookie. A session is created only after the 6-digit code is correct.
 * ------------------------------------------------------------------------ */
export const twoFactorChallenges = pgTable(
  "two_factor_challenges",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("two_factor_challenges_token_idx").on(t.tokenHash),
    index("two_factor_challenges_user_idx").on(t.userId),
  ],
);

/* ---------------------------------------------------------------------------
 * Student ID verification. Sellers submit an ID card; an admin approves it.
 * The uploaded file is private and only the owner and admins can open it.
 * ------------------------------------------------------------------------ */
export const studentVerifications = pgTable(
  "student_verifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    institution: text("institution").notNull(),
    studentIdNumber: text("student_id_number").notNull(),
    documentKey: text("document_key").notNull(),
    documentMime: text("document_mime").notNull(),
    status: verificationStatusEnum("status").notNull().default("PENDING"),
    reviewerId: text("reviewer_id").references(() => users.id, { onDelete: "set null" }),
    reviewNote: text("review_note"),
    /** Set after the decision: the private ID file is removed from storage. */
    documentDeletedAt: timestamp("document_deleted_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (t) => [
    index("verifications_status_idx").on(t.status, t.submittedAt),
    index("verifications_user_idx").on(t.userId),
  ],
);

/* ---------------------------------------------------------------------------
 * Listings
 * ------------------------------------------------------------------------ */
export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Same value as a listing_category enum member, e.g. ELECTRONICS. */
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(100),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const listings = pgTable(
  "listings",
  {
    id: text("id").primaryKey(),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    priceKobo: integer("price_kobo").notNull(),
    category: text("category").notNull(),
    condition: listingConditionEnum("condition").notNull().default("GOOD"),
    location: text("location").notNull(),
    status: listingStatusEnum("status").notNull().default("PENDING"),
    rejectionNote: text("rejection_note"),
    /** Scam phrases found in the text, joined with " | ". For moderators only. */
    riskFlags: text("risk_flags"),
    reviewedById: text("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
    quantity: integer("quantity").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true } ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("listings_status_created_idx").on(t.status, t.createdAt),
    index("listings_campus_idx").on(t.campusId, t.status),
    index("listings_seller_idx").on(t.sellerId),
    index("listings_category_idx").on(t.category),
    // Word search on title and description. Made by drizzle/0009_search_index.sql.
    index("listings_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
    index("listings_description_trgm_idx").using(
      "gin",
      sql`${t.description} gin_trgm_ops`,
    ),
  ],
);

export const listingImages = pgTable(
  "listing_images",
  {
    id: text("id").primaryKey(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    objectKey: text("object_key").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("listing_images_listing_idx").on(t.listingId, t.position)],
);

export const favorites = pgTable(
  "favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.listingId] })],
);

/* ---------------------------------------------------------------------------
 * Escrow orders. The buyer pays Kampivo, Kampivo holds the money
 * (PAYMENT_HELD), the seller hands over the item, the buyer confirms
 * (COMPLETED), then a payout is released to the seller.
 * Payment rows are created now with provider MOCK so live Paystack or
 * Flutterwave can be switched on later without a schema change.
 * ------------------------------------------------------------------------ */
export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    reference: text("reference").notNull(),
    listingId: text("listing_id").references(() => listings.id, { onDelete: "set null" }),
    buyerId: text("buyer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    titleSnapshot: text("title_snapshot").notNull(),
    amountKobo: integer("amount_kobo").notNull(),
    feeKobo: integer("fee_kobo").notNull().default(0),
    status: orderStatusEnum("status").notNull().default("AWAITING_PAYMENT"),
    deliveryMethod: text("delivery_method").notNull().default("PICKUP"),
    contactPhone: text("contact_phone").notNull(),
    note: text("note"),
    escrowHeldAt: timestamp("escrow_held_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("orders_reference_idx").on(t.reference),
    index("orders_buyer_idx").on(t.buyerId, t.createdAt),
    index("orders_seller_idx").on(t.sellerId, t.createdAt),
    index("orders_status_idx").on(t.status),
  ],
);

export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").references(() => orders.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    provider: paymentProviderEnum("provider").notNull().default("MOCK"),
    providerRef: text("provider_ref"),
    type: transactionTypeEnum("type").notNull(),
    amountKobo: integer("amount_kobo").notNull(),
    status: transactionStatusEnum("status").notNull().default("PENDING"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("transactions_order_idx").on(t.orderId),
    index("transactions_provider_ref_idx").on(t.provider, t.providerRef),
  ],
);

export const payouts = pgTable(
  "payouts",
  {
    id: text("id").primaryKey(),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    amountKobo: integer("amount_kobo").notNull(),
    status: payoutStatusEnum("status").notNull().default("PENDING"),
    providerRef: text("provider_ref"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("payouts_order_idx").on(t.orderId),
    index("payouts_seller_idx").on(t.sellerId, t.status),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amountKobo: integer("amount_kobo").notNull(),
    reason: text("reason").notNull(),
    status: refundStatusEnum("status").notNull().default("PENDING"),
    providerRef: text("provider_ref"),
    processedById: text("processed_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [index("refunds_order_idx").on(t.orderId)],
);

export const disputes = pgTable(
  "disputes",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    raisedById: text("raised_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: disputeStatusEnum("status").notNull().default("OPEN"),
    resolution: text("resolution"),
    resolvedById: text("resolved_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("disputes_status_idx").on(t.status, t.createdAt)],
);

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    listingId: text("listing_id").references(() => listings.id, { onDelete: "set null" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("reviews_order_idx").on(t.orderId),
    index("reviews_seller_idx").on(t.sellerId),
  ],
);

/* ---------------------------------------------------------------------------
 * Chat — schema is ready; the chat screens come in a later phase.
 * ------------------------------------------------------------------------ */
export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    listingId: text("listing_id").references(() => listings.id, { onDelete: "set null" }),
    buyerId: text("buyer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sellerId: text("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    /** Copy of the newest message, so the inbox needs no join into messages. */
    lastMessageBody: text("last_message_body"),
    lastMessageSenderId: text("last_message_sender_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("conversations_pair_idx").on(t.buyerId, t.sellerId)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    attachmentKey: text("attachment_key"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

/* ---------------------------------------------------------------------------
 * Admin audit log and notifications
 * ------------------------------------------------------------------------ */
/* ---------------------------------------------------------------------------
 * Reports. A signed-in student reports a listing or a seller. A moderator
 * reads the queue, acts or dismisses, and every decision goes to the audit log.
 * ------------------------------------------------------------------------ */
export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: reportTargetTypeEnum("target_type").notNull(),
    listingId: text("listing_id").references(() => listings.id, { onDelete: "cascade" }),
    reportedUserId: text("reported_user_id").references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: reportStatusEnum("status").notNull().default("OPEN"),
  /** Set only for CONVERSATION reports: the thread the report is about. */
  conversationId: text("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    resolvedById: text("resolved_by_id").references(() => users.id, { onDelete: "set null" }),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("reports_status_created_idx").on(t.status, t.createdAt),
    index("reports_reporter_idx").on(t.reporterId),
    index("reports_listing_idx").on(t.listingId),
    index("reports_user_idx").on(t.reportedUserId),
  ],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull().default("SYSTEM"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/* ---------------------------------------------------------------------------
 * Cleanup runs. One row per daily job. The health route reads the last good
 * run, so a job that stops is seen and not guessed.
 * ------------------------------------------------------------------------ */
export const cleanupRuns = pgTable(
  "cleanup_runs",
  {
    id: text("id").primaryKey(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok").notNull().default(false),
    counts: jsonb("counts"),
    error: text("error"),
  },
  (t) => [index("cleanup_runs_started_idx").on(t.startedAt)],
);

/* ---------------------------------------------------------------------------
 * Attempt limits. One row per key. The count and the reset time are
 * stored in the database, so the limit works when more than one server
 * runs the app. Old rows are removed when they expire.
 * ------------------------------------------------------------------------ */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("rate_limits_reset_idx").on(t.resetAt)],
);

/* ---------------------------------------------------------------------------
 * Account deletion requests. A student asks in settings. An admin approves
 * or rejects. On approval the account is removed at once, and the email,
 * phone and Student ID number stay blocked for 30 days (blocked_details).
 * The pending account is not signed out until an admin decides.
 * ------------------------------------------------------------------------ */
export const deletionRequestStatusEnum = pgEnum("deletion_request_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

export const deletionRequests = pgTable(
  "deletion_requests",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull().default(""),
    status: deletionRequestStatusEnum("status").notNull().default("PENDING"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedById: text("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (t) => [
    index("deletion_requests_status_idx").on(t.status, t.requestedAt),
    index("deletion_requests_user_idx").on(t.userId),
  ],
);

/* ---------------------------------------------------------------------------
 * Blocked details after a deletion. Email, phone and Student ID number are
 * stored as hashes, so the database does not keep the person's raw details.
 * A new account with the same detail is refused until the block ends
 * (30 days). Rows are removed after they expire.
 * ------------------------------------------------------------------------ */
export const blockedDetails = pgTable(
  "blocked_details",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    valueHash: text("value_hash").notNull(),
    blockedUntil: timestamp("blocked_until", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("blocked_details_kind_value_idx").on(t.kind, t.valueHash),
    index("blocked_details_until_idx").on(t.blockedUntil),
  ],
);

/* ---------------------------------------------------------------------------
 * Error events. One row per caught error, with the facts that explain it:
 * where it happened, the error name, message, code, stack and a short
 * context. Written by src/lib/diagnostics.ts. No foreign keys: a deleted
 * user or listing must never stop the log. Old rows are removed after
 * 30 days by the cleanup job.
 * ------------------------------------------------------------------------ */
export const errorEvents = pgTable(
  "error_events",
  {
    id: text("id").primaryKey(),
    /** request, action, client, job or startup. */
    source: text("source").notNull(),
    name: text("name").notNull(),
    message: text("message").notNull(),
    /** A short reason code, for example a Postgres code such as 23505. */
    code: text("code"),
    route: text("route"),
    method: text("method"),
    userId: text("user_id"),
    /** The Next.js error digest, so a user's screen can be matched to a row. */
    digest: text("digest"),
    stack: text("stack"),
    meta: jsonb("meta"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("error_events_created_idx").on(t.createdAt),
    index("error_events_source_idx").on(t.source, t.createdAt),
  ],
);

export type User = typeof users.$inferSelect;
export type Listing = typeof listings.$inferSelect;
export type Campus = typeof campuses.$inferSelect;
export type Order = typeof orders.$inferSelect;

export const userBlocks = pgTable(
  "user_blocks",
  {
    id: text("id").primaryKey(),
    blockerId: text("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_blocks_pair_idx").on(t.blockerId, t.blockedId), index("user_blocks_blocked_idx").on(t.blockedId)],
);

export const sellerWarnings = pgTable(
  "seller_warnings",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: text("listing_id").references(() => listings.id, { onDelete: "set null" }),
    issuedById: text("issued_by_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("seller_warnings_user_idx").on(t.userId, t.createdAt)],
);

export const announcements = pgTable(
  "announcements",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("announcements_campus_idx").on(t.campusId, t.createdAt)],
);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------------------------------------------------------------------
 * Buyer activity. A signed-in student's views and searches are recorded so
 * the account page can show real activity: items viewed, searches made,
 * and the categories they engage with most. One row per user + listing;
 * a repeat view updates viewed_at. Guests are not tracked here.
 * ------------------------------------------------------------------------ */
export const listingViews = pgTable(
  "listing_views",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("listing_views_user_listing_idx").on(t.userId, t.listingId),
    index("listing_views_user_at_idx").on(t.userId, t.viewedAt),
    index("listing_views_listing_idx").on(t.listingId),
  ],
);

export const userSearches = pgTable(
  "user_searches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("user_searches_user_at_idx").on(t.userId, t.createdAt)],
);

/* ---------------------------------------------------------------------------
 * Saved searches. A buyer saves a set of filters and gets a notification when
 * a new listing matches. Empty values mean "any". The match table stops the
 * same listing from notifying the same search twice after a re-approval.
 * ------------------------------------------------------------------------ */
export const savedSearches = pgTable(
  "saved_searches",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    query: text("query").notNull().default(""),
    category: text("category").notNull().default(""),
    campusSlug: text("campus_slug").notNull().default(""),
    condition: text("condition").notNull().default(""),
    minKobo: integer("min_kobo"),
    maxKobo: integer("max_kobo"),
    verifiedOnly: boolean("verified_only").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_searches_user_idx").on(t.userId, t.createdAt)],
);

export const savedSearchMatches = pgTable(
  "saved_search_matches",
  {
    savedSearchId: text("saved_search_id")
      .notNull()
      .references(() => savedSearches.id, { onDelete: "cascade" }),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.savedSearchId, t.listingId] }),
    index("saved_search_matches_listing_idx").on(t.listingId),
  ],
);

/* ---------------------------------------------------------------------------
 * Async virus scan queue. An upload goes to the quarantine prefix and a job
 * row is written. The worker scans the file, then copies it to the final key
 * when it is clean. Until then the final key does not exist.
 * ------------------------------------------------------------------------ */
export const scanJobs = pgTable(
  "scan_jobs",
  {
    id: text("id").primaryKey(),
    bucket: text("bucket").notNull(),
    ownerId: text("owner_id").notNull(),
    finalKey: text("final_key").notNull(),
    quarantineKey: text("quarantine_key").notNull(),
    mimeType: text("mime_type").notNull(),
    /** PENDING, PROCESSING, CLEAN, INFECTED or ERROR. */
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("scan_jobs_status_idx").on(t.status, t.createdAt),
    uniqueIndex("scan_jobs_final_key_idx").on(t.finalKey),
  ],
);