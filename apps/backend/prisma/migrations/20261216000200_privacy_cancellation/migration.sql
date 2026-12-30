-- Preserve every existing state and distinguish privacy from link revocation.
BEGIN;

ALTER TABLE appointment_change_requests
  DROP CONSTRAINT appointment_change_requests_status_check,
  ADD CONSTRAINT appointment_change_requests_status_check
    CHECK (status IN ('PENDING', 'REJECTED', 'WITHDRAWN', 'CANCELLED_LINK_REVOKED', 'APPLIED', 'CANCELLED_PRIVACY')),
  ADD CONSTRAINT privacy_cancellation_by_owner
    CHECK (status <> 'CANCELLED_PRIVACY' OR resolved_by = owner_id);

ALTER TABLE appointment_change_request_audit
  DROP CONSTRAINT appointment_change_request_audit_operation_check,
  ADD CONSTRAINT appointment_change_request_audit_operation_check
    CHECK (operation IN ('CREATE', 'REJECT', 'WITHDRAW', 'CANCEL_LINK_REVOKED', 'APPLY', 'CANCEL_PRIVACY'));

CREATE UNIQUE INDEX appointment_change_request_privacy_cancellation_once
  ON appointment_change_request_audit (request_id) WHERE operation = 'CANCEL_PRIVACY';

COMMIT;
