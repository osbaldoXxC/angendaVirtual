-- Draft only. No physical deletion or purge is implemented by this migration.
ALTER TABLE civil_appointments ADD COLUMN deleted_at TIMESTAMPTZ(3);
ALTER TABLE civil_appointment_revisions DROP CONSTRAINT civil_appointment_revisions_operation_check;
ALTER TABLE civil_appointment_revisions ADD CONSTRAINT civil_appointment_revisions_operation_check CHECK (operation IN ('CREATE', 'EDIT', 'DELETE', 'RESTORE'));
CREATE TABLE civil_appointment_deletion_receipts (
  owner_id UUID NOT NULL,
  request_key UUID NOT NULL,
  appointment_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('DELETE', 'RESTORE')),
  payload_digest CHAR(64) NOT NULL,
  result_version INTEGER NOT NULL CHECK (result_version > 0),
  PRIMARY KEY (owner_id, request_key),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
