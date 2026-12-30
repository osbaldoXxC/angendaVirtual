CREATE TABLE "scheduled_reminders" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL,
  "appointment_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "recipient_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "due_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "processed_at" TIMESTAMPTZ(3),
  "cancelled_at" TIMESTAMPTZ(3),
  FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE ("owner_id", "appointment_id", "revision", "recipient_id", "due_at"),
  CHECK ("processed_at" IS NULL OR "processed_at" >= "created_at"),
  CHECK ("cancelled_at" IS NULL OR "cancelled_at" >= "created_at")
);
CREATE INDEX "scheduled_reminders_owner_id_recipient_id_cancelled_at_processed_at_idx"
  ON "scheduled_reminders" ("owner_id", "recipient_id", "cancelled_at", "processed_at");

CREATE TABLE "reminder_outbox" (
  "id" UUID PRIMARY KEY,
  "reminder_id" UUID NOT NULL UNIQUE REFERENCES "scheduled_reminders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "dispatched_at" TIMESTAMPTZ(3),
  "cancelled_at" TIMESTAMPTZ(3),
  CHECK ("dispatched_at" IS NULL OR "dispatched_at" >= "created_at"),
  CHECK ("cancelled_at" IS NULL OR "cancelled_at" >= "created_at")
);
CREATE INDEX "reminder_outbox_cancelled_at_dispatched_at_idx" ON "reminder_outbox" ("cancelled_at", "dispatched_at");
