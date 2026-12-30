ALTER TABLE internal_notifications ADD COLUMN appointment_revision INTEGER;
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED',
    'ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED',
    'ASSIGNMENT_CREATED', 'ASSIGNMENT_ACKNOWLEDGED', 'ASSIGNMENT_COMPLETED'));
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_assignment_scope_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_assignment_scope_check
  CHECK ((kind IN ('ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED',
    'ASSIGNMENT_CREATED', 'ASSIGNMENT_ACKNOWLEDGED', 'ASSIGNMENT_COMPLETED')) = (assignment_id IS NOT NULL));
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_revision_scope_check
  CHECK ((kind IN ('ASSIGNMENT_ACKNOWLEDGED', 'ASSIGNMENT_COMPLETED') AND appointment_revision IS NOT NULL AND appointment_revision > 0)
    OR (kind NOT IN ('ASSIGNMENT_ACKNOWLEDGED', 'ASSIGNMENT_COMPLETED') AND appointment_revision IS NULL));
DROP INDEX internal_notifications_assignment_kind_key;
CREATE UNIQUE INDEX internal_notifications_assignment_kind_key ON internal_notifications(assignment_id, kind)
  WHERE assignment_id IS NOT NULL AND appointment_revision IS NULL;
CREATE UNIQUE INDEX internal_notifications_assignment_revision_kind_key ON internal_notifications(assignment_id, kind, appointment_revision)
  WHERE assignment_id IS NOT NULL AND appointment_revision IS NOT NULL;
