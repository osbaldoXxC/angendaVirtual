CREATE TABLE "approval_challenges" (
  "id" UUID PRIMARY KEY,
  "session_id" UUID NOT NULL REFERENCES "auth_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "request_id" UUID NOT NULL REFERENCES "appointment_change_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "request_version" INTEGER NOT NULL CHECK ("request_version" > 0),
  "code_digest" CHAR(64) NOT NULL CHECK ("code_digest" ~ '^[a-f0-9]{64}$'),
  "attempt_count" INTEGER NOT NULL DEFAULT 0 CHECK ("attempt_count" BETWEEN 0 AND 5),
  "issued_at" TIMESTAMPTZ(3) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "invalidated_at" TIMESTAMPTZ(3),
  CONSTRAINT "approval_code_lifetime" CHECK ("expires_at" = "issued_at" + INTERVAL '3 minutes')
);
CREATE INDEX "approval_challenges_session_id_issued_at_idx" ON "approval_challenges"("session_id", "issued_at");
CREATE INDEX "approval_challenges_request_id_idx" ON "approval_challenges"("request_id");

CREATE TABLE "approval_resend_events" (
  "id" UUID PRIMARY KEY,
  "challenge_id" UUID NOT NULL REFERENCES "approval_challenges"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "request_key" UUID NOT NULL,
  "reserved_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "approval_resend_events_challenge_id_request_key_key" UNIQUE ("challenge_id", "request_key")
);
CREATE INDEX "approval_resend_events_challenge_id_reserved_at_idx" ON "approval_resend_events"("challenge_id", "reserved_at");
