-- Kampivo: listing approval before it goes live, and user reports.
-- Safe to run more than once.

ALTER TYPE "listing_status" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "listing_status" ADD VALUE IF NOT EXISTS 'REJECTED';

CREATE TYPE "report_target_type" AS ENUM('LISTING', 'USER');
CREATE TYPE "report_status" AS ENUM('OPEN', 'ACTIONED', 'DISMISSED');

ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rejection_note" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reviewed_by_id" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'listings_reviewed_by_id_users_id_fk'
  ) THEN
    ALTER TABLE "listings"
      ADD CONSTRAINT "listings_reviewed_by_id_users_id_fk"
      FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "reports" (
  "id" text PRIMARY KEY NOT NULL,
  "reporter_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "target_type" "report_target_type" NOT NULL,
  "listing_id" text REFERENCES "listings"("id") ON DELETE CASCADE,
  "reported_user_id" text REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "details" text,
  "status" "report_status" NOT NULL DEFAULT 'OPEN',
  "resolved_by_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "resolution_note" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "resolved_at" timestamp with time zone
);

CREATE INDEX IF NOT EXISTS "reports_status_created_idx" ON "reports" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "reports_reporter_idx" ON "reports" ("reporter_id");
CREATE INDEX IF NOT EXISTS "reports_listing_idx" ON "reports" ("listing_id");
CREATE INDEX IF NOT EXISTS "reports_user_idx" ON "reports" ("reported_user_id");
CREATE INDEX IF NOT EXISTS "listings_status_created_idx" ON "listings" ("status", "created_at");
