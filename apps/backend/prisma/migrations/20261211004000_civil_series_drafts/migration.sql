-- Inert saved drafts only; not a scheduled or materialized series.
CREATE TABLE civil_series_drafts (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  calendar_id UUID NOT NULL,
  request_key UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  template JSONB NOT NULL CHECK (jsonb_typeof(template) = 'object'),
  rule JSONB NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  created_at TIMESTAMPTZ(3) NOT NULL,
  UNIQUE (owner_id, request_key),
  FOREIGN KEY (calendar_id, owner_id) REFERENCES calendars(id, owner_id) ON DELETE RESTRICT
);
CREATE INDEX civil_series_drafts_owner_id_idx ON civil_series_drafts(owner_id, id);
