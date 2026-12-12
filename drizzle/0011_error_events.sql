-- Error events: the reason for a failure, saved where an admin can read it.
-- No foreign keys on purpose. A deleted user must not stop the log.

CREATE TABLE IF NOT EXISTS "error_events" (
  "id" text PRIMARY KEY NOT NULL,
  "source" text NOT NULL,
  "name" text NOT NULL,
  "message" text NOT NULL,
  "code" text,
  "route" text,
  "method" text,
  "user_id" text,
  "digest" text,
  "stack" text,
  "meta" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "error_events_created_idx" ON "error_events" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "error_events_source_idx" ON "error_events" USING btree ("source", "created_at");
