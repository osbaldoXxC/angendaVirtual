-- Draft. Built-in modalities remain separate; this table stores user-defined names.
CREATE TABLE custom_modalities (
  id UUID NOT NULL,
  owner_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 256),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  retired_at TIMESTAMPTZ(3),
  PRIMARY KEY (id, owner_id),
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- Reuse after retirement is unresolved, so names remain reserved.
CREATE UNIQUE INDEX custom_modalities_owner_name ON custom_modalities (owner_id, lower(name));
CREATE TABLE custom_modality_receipts (
  owner_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  request_key UUID NOT NULL,
  modality_id UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  result_version INTEGER NOT NULL CHECK (result_version > 0),
  PRIMARY KEY (owner_id, actor_id, request_key),
  FOREIGN KEY (modality_id, owner_id) REFERENCES custom_modalities(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE custom_modality_revisions (
  modality_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  version INTEGER NOT NULL,
  actor_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('CREATE', 'EDIT', 'RETIRE')),
  occurred_at TIMESTAMPTZ(3) NOT NULL,
  snapshot JSONB NOT NULL,
  PRIMARY KEY (modality_id, owner_id, version),
  FOREIGN KEY (modality_id, owner_id) REFERENCES custom_modalities(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
