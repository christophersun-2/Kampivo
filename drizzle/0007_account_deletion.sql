-- Account deletion requests + 30-day blocked email/phone/Student ID.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'deletion_request_status') THEN
    CREATE TYPE deletion_request_status AS ENUM ('PENDING','APPROVED','REJECTED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS deletion_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '',
  status deletion_request_status NOT NULL DEFAULT 'PENDING',
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by_id text REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS deletion_requests_status_idx ON deletion_requests (status, requested_at);
CREATE INDEX IF NOT EXISTS deletion_requests_user_idx ON deletion_requests (user_id);

CREATE TABLE IF NOT EXISTS blocked_details (
  id text PRIMARY KEY,
  kind text NOT NULL,
  value_hash text NOT NULL,
  blocked_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS blocked_details_kind_value_idx ON blocked_details (kind, value_hash);
CREATE INDEX IF NOT EXISTS blocked_details_until_idx ON blocked_details (blocked_until);
