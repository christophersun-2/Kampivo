-- Word search stays fast as the listing table grows.
-- ILIKE '%word%' cannot use a normal index. A trigram index can.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS listings_title_trgm_idx
  ON listings USING gin (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS listings_description_trgm_idx
  ON listings USING gin (description gin_trgm_ops);
