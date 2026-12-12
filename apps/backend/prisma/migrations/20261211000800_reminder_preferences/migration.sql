CREATE TABLE "general_reminder_preferences" (
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "offset_ms" BIGINT NOT NULL CHECK ("offset_ms" BETWEEN 60000 AND 31536000000),
  PRIMARY KEY ("user_id", "offset_ms")
);
CREATE TABLE "appointment_reminder_preferences" (
  "owner_id" UUID NOT NULL,
  "appointment_id" UUID NOT NULL,
  "recipient_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "offset_ms" BIGINT NOT NULL CHECK ("offset_ms" BETWEEN 60000 AND 31536000000),
  "confirmed_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("owner_id", "appointment_id", "recipient_id", "offset_ms"),
  FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
