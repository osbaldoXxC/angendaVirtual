-- Infrastructure only. No route activates a series; consumers must be integrated first.
CREATE TABLE civil_recurrence_series (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  calendar_id UUID NOT NULL,
  current_revision INTEGER NOT NULL CHECK (current_revision > 0),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL,
  UNIQUE (id, owner_id),
  FOREIGN KEY (calendar_id, owner_id) REFERENCES calendars(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE civil_recurrence_revisions (
  series_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  effective_from_ordinal INTEGER NOT NULL CHECK (effective_from_ordinal >= 0),
  template JSONB NOT NULL CHECK (jsonb_typeof(template) = 'object'),
  rule JSONB NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  custom_modality_id UUID,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (series_id, owner_id, revision),
  FOREIGN KEY (series_id, owner_id) REFERENCES civil_recurrence_series(id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (custom_modality_id, owner_id) REFERENCES custom_modalities(id, owner_id) ON DELETE RESTRICT
);
ALTER TABLE civil_recurrence_series ADD CONSTRAINT civil_series_current_revision_fkey
  FOREIGN KEY (id, owner_id, current_revision) REFERENCES civil_recurrence_revisions(series_id, owner_id, revision)
  DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE civil_recurrence_revision_categories (
  series_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  revision INTEGER NOT NULL,
  category_id UUID NOT NULL,
  PRIMARY KEY (series_id, owner_id, revision, category_id),
  FOREIGN KEY (series_id, owner_id, revision) REFERENCES civil_recurrence_revisions(series_id, owner_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
-- One stable ordinal identifies a materialized occurrence. Appointment-level
-- history and terminal state continue to live on the referenced appointment.
CREATE TABLE civil_recurrence_occurrences (
  series_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  appointment_id UUID NOT NULL,
  source_revision INTEGER NOT NULL,
  nominal_date DATE NOT NULL,
  PRIMARY KEY (series_id, owner_id, ordinal),
  UNIQUE (appointment_id, owner_id),
  FOREIGN KEY (series_id, owner_id, source_revision) REFERENCES civil_recurrence_revisions(series_id, owner_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT
);
CREATE INDEX civil_recurrence_occurrences_owner_date_idx ON civil_recurrence_occurrences(owner_id, nominal_date, series_id, ordinal);
