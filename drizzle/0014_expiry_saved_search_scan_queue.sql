-- Student ID expiry and yearly re-check, saved-search alerts, async scan queue.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "student_verification_expires_at" timestamp with time zone;

-- Existing verified sellers get one year from their original check.
UPDATE "users"
SET "student_verification_expires_at" = "student_verified_at" + interval '1 year'
WHERE "student_verified_at" IS NOT NULL
  AND "student_verification_expires_at" IS NULL;

CREATE TABLE IF NOT EXISTS "saved_searches" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "query" text NOT NULL DEFAULT '',
  "category" text NOT NULL DEFAULT '',
  "campus_slug" text NOT NULL DEFAULT '',
  "condition" text NOT NULL DEFAULT '',
  "min_kobo" integer,
  "max_kobo" integer,
  "verified_only" boolean NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "saved_searches_user_idx" ON "saved_searches" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "saved_search_matches" (
  "saved_search_id" text NOT NULL REFERENCES "saved_searches"("id") ON DELETE CASCADE,
  "listing_id" text NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "saved_search_matches_pk" PRIMARY KEY ("saved_search_id", "listing_id")
);
CREATE INDEX IF NOT EXISTS "saved_search_matches_listing_idx" ON "saved_search_matches" ("listing_id");

CREATE TABLE IF NOT EXISTS "scan_jobs" (
  "id" text PRIMARY KEY NOT NULL,
  "bucket" text NOT NULL,
  "owner_id" text NOT NULL,
  "final_key" text NOT NULL,
  "quarantine_key" text NOT NULL,
  "mime_type" text NOT NULL,
  "status" text NOT NULL DEFAULT 'PENDING',
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "processed_at" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "scan_jobs_status_idx" ON "scan_jobs" ("status", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "scan_jobs_final_key_idx" ON "scan_jobs" ("final_key");
