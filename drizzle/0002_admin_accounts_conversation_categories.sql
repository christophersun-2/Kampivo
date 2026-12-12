-- Admin accounts management, conversation reports, and managed categories.
-- categories.key keeps the same values as the old listing_category enum, so
-- existing listings keep working. The table only controls the label, the
-- order, and whether a category can be picked for a new listing.
CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO categories (key, label, sort_order) VALUES
  ('ELECTRONICS', 'Electronics', 10),
  ('BOOKS', 'Books', 20),
  ('FASHION', 'Fashion', 30),
  ('HOME_LIVING', 'Home & Living', 40),
  ('CAMPUS_ESSENTIALS', 'Campus Essentials', 50),
  ('SERVICES', 'Services', 60)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
ALTER TYPE report_target_type ADD VALUE IF NOT EXISTS 'CONVERSATION';
--> statement-breakpoint
ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS conversation_id text REFERENCES conversations(id) ON DELETE SET NULL;
