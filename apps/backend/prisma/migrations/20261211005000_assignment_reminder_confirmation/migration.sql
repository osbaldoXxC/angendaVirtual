-- An incoming responsible person requires an explicit owner decision.
CREATE TABLE assignment_reminder_confirmations (
  assignment_id UUID PRIMARY KEY REFERENCES appointment_assignments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  owner_id UUID NOT NULL,
  appointment_id UUID NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL,
  confirmed_at TIMESTAMPTZ(3),
  request_key UUID,
  payload_digest CHAR(64),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE (owner_id, request_key),
  CHECK ((confirmed_at IS NULL AND request_key IS NULL AND payload_digest IS NULL) OR
         (confirmed_at IS NOT NULL AND request_key IS NOT NULL AND payload_digest IS NOT NULL AND confirmed_at >= created_at))
);
CREATE INDEX assignment_reminder_confirmations_owner_appointment_idx ON assignment_reminder_confirmations(owner_id, appointment_id);
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED',
    'ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED'));
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_assignment_scope_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_assignment_scope_check
  CHECK ((kind IN ('ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED')) = (assignment_id IS NOT NULL));
