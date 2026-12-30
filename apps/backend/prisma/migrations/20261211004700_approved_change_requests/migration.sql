-- Applied requests and their neutral inbox intent, without enabling dispatch.
ALTER TABLE appointment_change_requests DROP CONSTRAINT appointment_change_requests_status_check;
ALTER TABLE appointment_change_requests ADD CONSTRAINT appointment_change_requests_status_check
  CHECK (status IN ('PENDING', 'REJECTED', 'WITHDRAWN', 'CANCELLED_LINK_REVOKED', 'APPLIED'));
ALTER TABLE appointment_change_request_audit DROP CONSTRAINT appointment_change_request_audit_operation_check;
ALTER TABLE appointment_change_request_audit ADD CONSTRAINT appointment_change_request_audit_operation_check
  CHECK (operation IN ('CREATE', 'REJECT', 'WITHDRAW', 'CANCEL_LINK_REVOKED', 'APPLY'));
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN', 'CHANGE_REQUEST_APPLIED'));
