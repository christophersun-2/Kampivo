-- CMS part 3: let the admin create new categories.
-- listings.category was a Postgres enum (listing_category) with 6 fixed values.
-- Change it to plain text so a category key created in the admin panel can be used.
-- Existing values stay the same. Safe and reversible by type only.
ALTER TABLE listings ALTER COLUMN category TYPE text USING category::text;
