-- Draft migration: apply only through the migration gate.
CREATE TABLE categories (
  id UUID PRIMARY KEY, owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0), color TEXT NOT NULL CHECK (length(btrim(color)) > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0), created_at TIMESTAMPTZ(3) NOT NULL,
  retired_at TIMESTAMPTZ(3), UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX categories_owner_active_name_key ON categories(owner_id, lower(name)) WHERE retired_at IS NULL;
CREATE TABLE category_receipts (
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT, request_key UUID NOT NULL,
  category_id UUID NOT NULL, payload_digest CHAR(64) NOT NULL, result_version INTEGER NOT NULL,
  PRIMARY KEY (owner_id, request_key),
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE category_revisions (
  category_id UUID NOT NULL, owner_id UUID NOT NULL, version INTEGER NOT NULL, actor_id UUID NOT NULL REFERENCES users(id),
  operation TEXT NOT NULL CHECK (operation IN ('CREATE')), occurred_at TIMESTAMPTZ(3) NOT NULL, snapshot JSONB NOT NULL,
  PRIMARY KEY (category_id, version), FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE timed_appointment_category_sets (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
  PRIMARY KEY (appointment_id, revision),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE timed_appointment_category_revisions (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, revision INTEGER NOT NULL, category_id UUID NOT NULL,
  PRIMARY KEY (appointment_id, revision, category_id),
  FOREIGN KEY (appointment_id, revision) REFERENCES timed_appointment_category_sets(appointment_id, revision) ON DELETE RESTRICT,
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
CREATE TABLE timed_appointment_categories (
  appointment_id UUID NOT NULL, owner_id UUID NOT NULL, category_id UUID NOT NULL,
  PRIMARY KEY (appointment_id, category_id),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (category_id, owner_id) REFERENCES categories(id, owner_id) ON DELETE RESTRICT
);
ALTER TABLE timed_appointment_audit DROP CONSTRAINT timed_appointment_audit_operation_check;
ALTER TABLE timed_appointment_audit ADD CONSTRAINT timed_appointment_audit_operation_check
  CHECK (operation IN ('CREATE', 'EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN', 'COMPLETE_COLLECTIVE', 'REMOVE_ASSIGNMENT', 'PRIVATIZE', 'SHARE', 'CATEGORIES'));
ALTER TABLE timed_appointment_mutation_receipts DROP CONSTRAINT timed_appointment_mutation_receipts_operation_check;
ALTER TABLE timed_appointment_mutation_receipts ADD CONSTRAINT timed_appointment_mutation_receipts_operation_check
  CHECK (operation IN ('EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN', 'REMOVE_ASSIGNMENT', 'PRIVATIZE', 'SHARE', 'CATEGORIES'));
ALTER TABLE timed_appointment_revisions DROP CONSTRAINT timed_appointment_revisions_operation_check;
ALTER TABLE timed_appointment_revisions ADD CONSTRAINT timed_appointment_revisions_operation_check
  CHECK (operation IN ('CREATE', 'EDIT', 'CANCEL', 'DELETE', 'RESTORE', 'ASSIGN', 'REMOVE_ASSIGNMENT', 'PRIVATIZE', 'SHARE', 'CATEGORIES'));
