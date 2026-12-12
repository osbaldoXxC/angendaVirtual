-- Draft edits are optimistic and replayable. This does not activate a series.
ALTER TABLE civil_series_drafts ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0);
ALTER TABLE civil_series_drafts ADD CONSTRAINT civil_series_drafts_id_owner_key UNIQUE (id, owner_id);
CREATE TABLE civil_series_draft_edit_receipts (
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_key UUID NOT NULL,
  draft_id UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  result_version INTEGER NOT NULL CHECK (result_version > 1),
  PRIMARY KEY (owner_id, request_key),
  FOREIGN KEY (draft_id, owner_id) REFERENCES civil_series_drafts(id, owner_id) ON DELETE RESTRICT
);
