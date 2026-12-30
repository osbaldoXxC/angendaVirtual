ALTER TABLE "appointment_assignments" ADD COLUMN "link_revision" INTEGER;
ALTER TABLE "appointment_assignments" ADD CONSTRAINT "assignment_link_revision_positive" CHECK ("link_revision" IS NULL OR "link_revision" > 0);

CREATE TABLE "appointment_acknowledgments" (
  "assignment_id" UUID NOT NULL REFERENCES "appointment_assignments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "acknowledged_at" TIMESTAMPTZ(3),
  PRIMARY KEY ("assignment_id", "revision"),
  CHECK ("acknowledged_at" IS NULL OR "acknowledged_at" >= "created_at")
);

ALTER TABLE "appointment_assignment_audit" DROP CONSTRAINT "appointment_assignment_audit_operation_check";
ALTER TABLE "appointment_assignment_audit" ADD CONSTRAINT "appointment_assignment_audit_operation_check"
  CHECK ("operation" IN ('REMOVE_ON_LINK_REVOCATION', 'RETURN_TO_OWNER', 'ASSIGN'));
ALTER TABLE "timed_appointment_audit" DROP CONSTRAINT "timed_appointment_audit_operation_check";
ALTER TABLE "timed_appointment_audit" ADD CONSTRAINT "timed_appointment_audit_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN'));
ALTER TABLE "timed_appointment_mutation_receipts" DROP CONSTRAINT "timed_appointment_mutation_receipts_operation_check";
ALTER TABLE "timed_appointment_mutation_receipts" ADD CONSTRAINT "timed_appointment_mutation_receipts_operation_check"
  CHECK ("operation" IN ('EDIT', 'CANCEL', 'COMPLETE', 'DELETE', 'RESTORE', 'ASSIGN'));
ALTER TABLE "timed_appointment_revisions" DROP CONSTRAINT "timed_appointment_revisions_operation_check";
ALTER TABLE "timed_appointment_revisions" ADD CONSTRAINT "timed_appointment_revisions_operation_check"
  CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL', 'DELETE', 'RESTORE', 'ASSIGN'));
