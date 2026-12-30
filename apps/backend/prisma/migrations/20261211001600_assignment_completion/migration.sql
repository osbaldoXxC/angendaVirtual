ALTER TABLE "appointment_assignments" ADD COLUMN "completed_revision" INTEGER;
ALTER TABLE "appointment_assignments" ADD CONSTRAINT "assignment_completed_revision_valid"
  CHECK ("completed_revision" IS NULL OR ("completed_revision" > 0 AND "completed_at" IS NOT NULL));
ALTER TABLE "appointment_assignment_audit" DROP CONSTRAINT "appointment_assignment_audit_operation_check";
ALTER TABLE "appointment_assignment_audit" ADD CONSTRAINT "appointment_assignment_audit_operation_check"
  CHECK ("operation" IN ('REMOVE_ON_LINK_REVOCATION', 'RETURN_TO_OWNER', 'ASSIGN', 'ACKNOWLEDGE', 'COMPLETE'));
ALTER TABLE "timed_appointment_audit" DROP CONSTRAINT "timed_appointment_audit_operation_check";
ALTER TABLE "timed_appointment_audit" ADD CONSTRAINT "timed_appointment_audit_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN', 'COMPLETE_COLLECTIVE'));
