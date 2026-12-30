-- Draft migration; applying it requires the separate migration gate.
CREATE UNIQUE INDEX "calendars_id_owner_id_key" ON "calendars"("id", "owner_id");

CREATE TABLE "timed_appointments" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL,
  "calendar_id" UUID NOT NULL,
  "title" TEXT NOT NULL CHECK (length(btrim("title")) > 0),
  "reason" TEXT NOT NULL CHECK (length(btrim("reason")) > 0),
  "place" TEXT NOT NULL CHECK (length(btrim("place")) > 0),
  "address" TEXT,
  "modality" TEXT NOT NULL CHECK ("modality" IN ('IN_PERSON', 'VIRTUAL', 'PHONE')),
  "priority" TEXT NOT NULL CHECK ("priority" IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  "visibility" TEXT NOT NULL CHECK ("visibility" IN ('PRIVATE', 'SHARED')),
  "time_zone" TEXT NOT NULL,
  "starts_at" TIMESTAMPTZ(3) NOT NULL,
  "ends_at" TIMESTAMPTZ(3),
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "deleted_at" TIMESTAMPTZ(3),
  "cancelled_at" TIMESTAMPTZ(3),
  CONSTRAINT "timed_appointments_time_check" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at"),
  CONSTRAINT "timed_appointments_address_check" CHECK ("modality" <> 'IN_PERSON' OR ("address" IS NOT NULL AND length(btrim("address")) > 0)),
  CONSTRAINT "timed_appointments_calendar_owner_fkey" FOREIGN KEY ("calendar_id", "owner_id") REFERENCES "calendars"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "timed_appointments_owner_id_starts_at_idx" ON "timed_appointments"("owner_id", "starts_at");
CREATE UNIQUE INDEX "timed_appointments_id_owner_id_key" ON "timed_appointments"("id", "owner_id");

CREATE TABLE "timed_appointment_requests" (
  "owner_id" UUID NOT NULL,
  "request_key" UUID NOT NULL,
  "payload_digest" CHAR(64) NOT NULL,
  "appointment_id" UUID NOT NULL UNIQUE,
  PRIMARY KEY ("owner_id", "request_key"),
  CONSTRAINT "timed_appointment_requests_event_owner_fkey" FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "timed_appointment_audit" (
  "id" UUID PRIMARY KEY,
  "appointment_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL')),
  "occurred_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "timed_appointment_audit_event_owner_fkey" FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "timed_appointment_audit_actor_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "timed_appointment_audit_appointment_id_owner_id_idx" ON "timed_appointment_audit"("appointment_id", "owner_id");

CREATE TABLE "timed_appointment_mutation_receipts" (
  "owner_id" UUID NOT NULL,
  "request_key" UUID NOT NULL,
  "appointment_id" UUID NOT NULL,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('EDIT', 'CANCEL')),
  "payload_digest" CHAR(64) NOT NULL,
  "result_version" INTEGER NOT NULL CHECK ("result_version" > 0),
  PRIMARY KEY ("owner_id", "request_key"),
  CONSTRAINT "timed_mutation_receipts_event_owner_fkey" FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "timed_appointment_mutation_receipts_appointment_id_owner_id_idx" ON "timed_appointment_mutation_receipts"("appointment_id", "owner_id");
CREATE TABLE "timed_appointment_revisions" (
  "appointment_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "actor_id" UUID NOT NULL,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('CREATE', 'EDIT', 'CANCEL')),
  "occurred_at" TIMESTAMPTZ(3) NOT NULL,
  "snapshot" JSONB NOT NULL,
  PRIMARY KEY ("appointment_id", "version"),
  CONSTRAINT "timed_revision_event_owner_fkey" FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "timed_revision_actor_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
