ALTER TABLE "appointment_assignment_audit" DROP CONSTRAINT "appointment_assignment_audit_operation_check";
ALTER TABLE "appointment_assignment_audit" ADD CONSTRAINT "appointment_assignment_audit_operation_check"
  CHECK ("operation" IN ('REMOVE_ON_LINK_REVOCATION', 'RETURN_TO_OWNER', 'ASSIGN', 'ACKNOWLEDGE', 'COMPLETE', 'REMOVE', 'REMOVE_ON_PRIVATIZATION'));
ALTER TABLE "timed_appointment_audit" DROP CONSTRAINT "timed_appointment_audit_operation_check";
ALTER TABLE "timed_appointment_audit" ADD CONSTRAINT "timed_appointment_audit_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN', 'COMPLETE_COLLECTIVE', 'REMOVE_ASSIGNMENT', 'PRIVATIZE'));
ALTER TABLE "timed_appointment_mutation_receipts" DROP CONSTRAINT "timed_appointment_mutation_receipts_operation_check";
ALTER TABLE "timed_appointment_mutation_receipts" ADD CONSTRAINT "timed_appointment_mutation_receipts_operation_check"
  CHECK ("operation" IN ('EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN', 'REMOVE_ASSIGNMENT', 'PRIVATIZE'));
ALTER TABLE "timed_appointment_revisions" DROP CONSTRAINT "timed_appointment_revisions_operation_check";
ALTER TABLE "timed_appointment_revisions" ADD CONSTRAINT "timed_appointment_revisions_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'DELETE', 'RESTORE', 'ASSIGN', 'REMOVE_ASSIGNMENT', 'PRIVATIZE'));
