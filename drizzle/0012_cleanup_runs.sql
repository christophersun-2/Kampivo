-- One row per cleanup run. The health route reads the last good run, so a
-- stale or failed daily job is visible instead of silent.

CREATE TABLE IF NOT EXISTS "cleanup_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  "ok" boolean DEFAULT false NOT NULL,
  "counts" jsonb,
  "error" text
);

CREATE INDEX IF NOT EXISTS "cleanup_runs_started_idx" ON "cleanup_runs" USING btree ("started_at");
