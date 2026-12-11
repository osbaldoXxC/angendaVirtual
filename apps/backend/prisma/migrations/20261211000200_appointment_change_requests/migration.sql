CREATE TABLE "appointment_change_requests" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL,
  "appointment_id" UUID NOT NULL,
  "requester_id" UUID NOT NULL,
  "link_revision" INTEGER NOT NULL CHECK ("link_revision" > 0),
  "base_version" INTEGER NOT NULL CHECK ("base_version" > 0),
  "request_key" UUID NOT NULL,
  "payload_digest" CHAR(64) NOT NULL,
  "patch" JSONB NOT NULL,
  "status" TEXT NOT NULL CHECK ("status" IN ('PENDING', 'REJECTED', 'WITHDRAWN')),
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "resolved_at" TIMESTAMPTZ(3),
  "resolved_by" UUID,
  "reason" TEXT,
  CONSTRAINT "change_request_deadline_check" CHECK ("expires_at" = "created_at" + INTERVAL '168 hours'),
  CONSTRAINT "change_request_resolution_check" CHECK (("status" = 'PENDING' AND "resolved_at" IS NULL AND "resolved_by" IS NULL) OR ("status" <> 'PENDING' AND "resolved_at" IS NOT NULL AND "resolved_by" IS NOT NULL)),
  CONSTRAINT "change_request_event_owner_fkey" FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "change_request_link_fkey" FOREIGN KEY ("owner_id", "requester_id") REFERENCES "owner_assistant_links"("owner_id", "assistant_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "change_request_resolver_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE ("owner_id", "requester_id", "request_key")
);
CREATE INDEX "appointment_change_requests_owner_status_expires_at_idx" ON "appointment_change_requests"("owner_id", "status", "expires_at");
CREATE INDEX "appointment_change_requests_appointment_id_owner_id_idx" ON "appointment_change_requests"("appointment_id", "owner_id");

CREATE TABLE "appointment_change_request_audit" (
  "id" UUID PRIMARY KEY,
  "request_id" UUID NOT NULL REFERENCES "appointment_change_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('CREATE', 'REJECT', 'WITHDRAW')),
  "occurred_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "appointment_change_request_audit_request_id_idx" ON "appointment_change_request_audit"("request_id");
