-- Safety and monitoring columns.
-- risk_flags: the scam phrases found in a listing's text. Shown to moderators.
-- document_deleted_at: set when the Student ID file is removed after the
-- decision, so the private photo does not stay in storage for ever.

ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "risk_flags" text;
ALTER TABLE "student_verifications" ADD COLUMN IF NOT EXISTS "document_deleted_at" timestamp with time zone;
