CREATE TABLE "appointment_assignments" (
  "id" UUID PRIMARY KEY,
  "appointment_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "assignee_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "completed_at" TIMESTAMPTZ(3),
  "removed_at" TIMESTAMPTZ(3),
  FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ("completed_at" IS NULL OR "completed_at" >= "created_at"),
  CHECK ("removed_at" IS NULL OR "removed_at" >= "created_at")
);
CREATE UNIQUE INDEX "appointment_assignments_active_key" ON "appointment_assignments" ("appointment_id", "assignee_id") WHERE "removed_at" IS NULL;
CREATE INDEX "appointment_assignments_owner_id_assignee_id_removed_at_idx" ON "appointment_assignments" ("owner_id", "assignee_id", "removed_at");

CREATE TABLE "appointment_assignment_audit" (
  "id" UUID PRIMARY KEY,
  "assignment_id" UUID NOT NULL REFERENCES "appointment_assignments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('REMOVE_ON_LINK_REVOCATION', 'RETURN_TO_OWNER')),
  "occurred_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "appointment_assignment_audit_assignment_id_occurred_at_idx" ON "appointment_assignment_audit" ("assignment_id", "occurred_at");

ALTER TABLE "appointment_change_requests" DROP CONSTRAINT "appointment_change_requests_status_check";
ALTER TABLE "appointment_change_requests" ADD CONSTRAINT "appointment_change_requests_status_check"
  CHECK ("status" IN ('PENDING', 'REJECTED', 'WITHDRAWN', 'CANCELLED_LINK_REVOKED'));
ALTER TABLE "appointment_change_request_audit" DROP CONSTRAINT "appointment_change_request_audit_operation_check";
ALTER TABLE "appointment_change_request_audit" ADD CONSTRAINT "appointment_change_request_audit_operation_check"
  CHECK ("operation" IN ('CREATE', 'REJECT', 'WITHDRAW', 'CANCEL_LINK_REVOKED'));
