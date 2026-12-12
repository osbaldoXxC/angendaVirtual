-- Notifications contain neutral event metadata; no transport is activated.
ALTER TABLE internal_notifications ADD COLUMN assignment_id UUID REFERENCES appointment_assignments(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN',
    'CHANGE_REQUEST_APPLIED', 'ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM'));
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_assignment_scope_check
  CHECK ((kind IN ('ASSIGNMENT_REASSIGNED_TO', 'ASSIGNMENT_REASSIGNED_FROM')) = (assignment_id IS NOT NULL));
