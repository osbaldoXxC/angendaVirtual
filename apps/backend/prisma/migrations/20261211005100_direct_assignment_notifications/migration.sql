-- Assignment notifications also cover direct assignments without a change request.
ALTER TABLE internal_notifications ALTER COLUMN change_request_id DROP NOT NULL;
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED',
    'ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED', 'ASSIGNMENT_CREATED'));
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_assignment_scope_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_assignment_scope_check
  CHECK ((kind IN ('ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM', 'ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED', 'ASSIGNMENT_CREATED')) = (assignment_id IS NOT NULL));
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_request_scope_check
  CHECK (kind NOT IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED') OR change_request_id IS NOT NULL);
CREATE UNIQUE INDEX internal_notifications_assignment_kind_key ON internal_notifications(assignment_id, kind) WHERE assignment_id IS NOT NULL;
