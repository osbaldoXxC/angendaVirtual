-- Draft only. Historical corrections use their own revision so completed
-- assignment acknowledgments remain attached to the original appointment version.
ALTER TABLE timed_appointments ADD COLUMN historical_revision INTEGER NOT NULL DEFAULT 0 CHECK (historical_revision >= 0);
CREATE TABLE timed_appointment_historical_corrections (
  appointment_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_key UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  occurred_at TIMESTAMPTZ(3) NOT NULL,
  previous_content JSONB NOT NULL,
  corrected_content JSONB NOT NULL,
  justification TEXT NOT NULL CHECK (length(btrim(justification)) > 0),
  PRIMARY KEY (appointment_id, revision),
  UNIQUE (owner_id, request_key),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
