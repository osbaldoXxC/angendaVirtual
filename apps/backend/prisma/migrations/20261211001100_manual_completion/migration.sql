ALTER TABLE "timed_appointments"
  ADD COLUMN "completed_at" TIMESTAMPTZ(3),
  ADD COLUMN "completion_revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "timed_appointments" ADD CONSTRAINT "timed_completion_state" CHECK (
  ("completed_at" IS NULL AND "completion_revision" = 0)
  OR ("completed_at" IS NOT NULL AND "completion_revision" = 1)
);
ALTER TABLE "timed_appointment_audit" DROP CONSTRAINT "timed_appointment_audit_operation_check";
ALTER TABLE "timed_appointment_audit" ADD CONSTRAINT "timed_appointment_audit_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'COMPLETE'));
ALTER TABLE "timed_appointment_mutation_receipts" DROP CONSTRAINT "timed_appointment_mutation_receipts_operation_check";
ALTER TABLE "timed_appointment_mutation_receipts" ADD CONSTRAINT "timed_appointment_mutation_receipts_operation_check"
  CHECK ("operation" IN ('EDIT', 'CANCEL', 'COMPLETE'));
