-- Preserve an explicit reason when deletion removes an active responsibility.
ALTER TABLE appointment_assignment_audit DROP CONSTRAINT appointment_assignment_audit_operation_check;
ALTER TABLE appointment_assignment_audit ADD CONSTRAINT appointment_assignment_audit_operation_check
  CHECK (operation IN ('REMOVE_ON_LINK_REVOCATION', 'RETURN_TO_OWNER', 'ASSIGN', 'ACKNOWLEDGE', 'COMPLETE', 'REMOVE', 'REMOVE_ON_PRIVATIZATION', 'REMOVE_ON_DELETE'));
