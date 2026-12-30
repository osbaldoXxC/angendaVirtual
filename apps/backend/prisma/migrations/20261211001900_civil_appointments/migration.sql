-- Draft migration: apply only through the migration gate.
CREATE TABLE civil_appointments (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  calendar_id UUID NOT NULL,
  temporal_type TEXT NOT NULL CHECK (temporal_type IN ('DATE_ONLY', 'ALL_DAY')),
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) > 0),
  place TEXT NOT NULL CHECK (length(btrim(place)) > 0),
  address TEXT,
  modality TEXT NOT NULL CHECK (modality IN ('IN_PERSON', 'VIRTUAL', 'PHONE')),
  priority TEXT NOT NULL CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  visibility TEXT NOT NULL CHECK (visibility IN ('PRIVATE', 'SHARED')),
  start_date DATE NOT NULL,
  end_date DATE,
  busy BOOLEAN,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ(3) NOT NULL,
  CHECK (modality <> 'IN_PERSON' OR (address IS NOT NULL AND length(btrim(address)) > 0)),
  CHECK ((temporal_type = 'DATE_ONLY' AND end_date IS NULL AND busy IS NULL) OR
         (temporal_type = 'ALL_DAY' AND end_date IS NOT NULL AND end_date > start_date AND busy IS NOT NULL)),
  FOREIGN KEY (calendar_id, owner_id) REFERENCES calendars(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE (id, owner_id)
);
CREATE INDEX civil_appointments_owner_date_idx ON civil_appointments(owner_id, start_date, id);
CREATE TABLE civil_appointment_requests (
  owner_id UUID NOT NULL,
  request_key UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  appointment_id UUID NOT NULL UNIQUE,
  PRIMARY KEY (owner_id, request_key),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE civil_appointment_revisions (
  appointment_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  operation TEXT NOT NULL CHECK (operation = 'CREATE'),
  occurred_at TIMESTAMPTZ(3) NOT NULL,
  snapshot JSONB NOT NULL,
  PRIMARY KEY (appointment_id, version),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
