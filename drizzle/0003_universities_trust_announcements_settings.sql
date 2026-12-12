-- Universities system, trust tools, announcements and settings.
-- Campuses already exist. This migration adds the missing columns and tables.
--> statement-breakpoint
ALTER TYPE listing_status ADD VALUE IF NOT EXISTS 'EXPIRED';
--> statement-breakpoint
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS shop_name text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS shop_location text,
  ADD COLUMN IF NOT EXISTS open_hours text;
--> statement-breakpoint
ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS expires_at timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS user_blocks (
  id text PRIMARY KEY,
  blocker_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS user_blocks_pair_idx ON user_blocks (blocker_id, blocked_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks (blocked_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS seller_warnings (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id text REFERENCES listings(id) ON DELETE SET NULL,
  issued_by_id text REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  note text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS seller_warnings_user_idx ON seller_warnings (user_id, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS announcements (
  id text PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL,
  campus_id text REFERENCES campuses(id) ON DELETE SET NULL,
  created_by_id text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS announcements_campus_idx ON announcements (campus_id, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO app_settings (key, value) VALUES
  ('site_announcement', ''),
  ('registration_open', 'true'),
  ('default_listing_expiry_days', '30')
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
-- Launch universities. UNIPORT is live. RSU is live for the staged launch.
-- IAUE stays closed until the admin opens it.
INSERT INTO campuses (id, name, slug, institution, city, state, is_active)
VALUES ('rsu', 'RSU', 'rsu', 'Rivers State University', 'Port Harcourt', 'Rivers', true)
ON CONFLICT (slug) DO UPDATE SET is_active = true;
