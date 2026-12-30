-- Draft only: receipts and revisions for owner edits of existing civil events.
ALTER TABLE civil_appointment_revisions DROP CONSTRAINT civil_appointment_revisions_operation_check;
ALTER TABLE civil_appointment_revisions ADD CONSTRAINT civil_appointment_revisions_operation_check CHECK (operation IN ('CREATE', 'EDIT'));
CREATE TABLE civil_appointment_mutation_receipts (
  owner_id UUID NOT NULL,
  request_key UUID NOT NULL,
  appointment_id UUID NOT NULL,
  payload_digest CHAR(64) NOT NULL,
  result_version INTEGER NOT NULL CHECK (result_version > 0),
  PRIMARY KEY (owner_id, request_key),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
