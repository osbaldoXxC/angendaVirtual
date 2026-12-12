-- Draft only: ownership and historical category references for civil events.
CREATE TABLE civil_appointment_category_sets (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
  PRIMARY KEY (appointment_id, revision),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE civil_appointment_categories (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, category_id UUID NOT NULL,
  PRIMARY KEY (appointment_id, category_id),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE civil_appointment_category_revisions (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, revision INTEGER NOT NULL, category_id UUID NOT NULL,
  PRIMARY KEY (appointment_id, revision, category_id),
  FOREIGN KEY (appointment_id, revision) REFERENCES civil_appointment_category_sets(appointment_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
