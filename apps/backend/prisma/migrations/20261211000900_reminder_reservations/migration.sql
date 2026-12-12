ALTER TABLE "scheduled_reminders" ADD COLUMN "confirmed_at" TIMESTAMPTZ(3);
ALTER TABLE "scheduled_reminders" ADD CONSTRAINT "reminder_confirmation_time" CHECK ("confirmed_at" IS NULL OR "confirmed_at" >= "created_at");
ALTER TABLE "reminder_outbox"
  ADD COLUMN "reservation_digest" CHAR(64),
  ADD COLUMN "reservation_session_id" UUID REFERENCES "auth_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN "reserved_at" TIMESTAMPTZ(3),
  ADD COLUMN "reserved_until" TIMESTAMPTZ(3),
  ADD COLUMN "delivery_attempted_at" TIMESTAMPTZ(3);
ALTER TABLE "reminder_outbox" ADD CONSTRAINT "reminder_reservation_fields" CHECK (
  ("reservation_digest" IS NULL AND "reservation_session_id" IS NULL AND "reserved_at" IS NULL AND "reserved_until" IS NULL)
  OR ("reservation_digest" IS NOT NULL AND "reservation_digest" ~ '^[a-f0-9]{64}$' AND "reservation_session_id" IS NOT NULL
      AND "reserved_at" IS NOT NULL AND "reserved_until" IS NOT NULL AND "reserved_until" > "reserved_at")
);
