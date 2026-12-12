-- Retain only a minimal idempotency tombstone after a confirmed discard.
ALTER TABLE civil_series_drafts ADD COLUMN discarded_at TIMESTAMPTZ(3), ADD COLUMN discard_key UUID;
ALTER TABLE civil_series_drafts ADD CONSTRAINT civil_series_draft_discard_pair CHECK ((discarded_at IS NULL) = (discard_key IS NULL));
CREATE UNIQUE INDEX civil_series_draft_discard_key_idx ON civil_series_drafts(owner_id, discard_key);
