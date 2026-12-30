-- Draft: completion is separate from semantic versions and deletion.
ALTER TABLE civil_appointments ADD COLUMN completed_at TIMESTAMPTZ(3);
CREATE TABLE civil_appointment_completions (
  appointment_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  request_key UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  appointment_version INTEGER NOT NULL CHECK (appointment_version > 0),
  completed_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (appointment_id, owner_id),
  UNIQUE (owner_id, request_key),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
