BEGIN;

CREATE TABLE "recovery_regeneration_challenges" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "code_digest" CHAR(64) NOT NULL,
    "credential_digest" CHAR(64) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "invalidated_at" TIMESTAMPTZ(3),
    "proof_digest" CHAR(64),
    "proof_issued_at" TIMESTAMPTZ(3),
    "proof_expires_at" TIMESTAMPTZ(3),
    "proof_consumed_at" TIMESTAMPTZ(3),
    CONSTRAINT "recovery_regeneration_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recovery_regeneration_challenges_proof_digest_key" UNIQUE ("proof_digest"),
    CONSTRAINT "recovery_regeneration_challenges_session_id_fkey" FOREIGN KEY ("session_id")
        REFERENCES "auth_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "recovery_regeneration_challenges_code_format" CHECK ("code_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "recovery_regeneration_challenges_credential_format" CHECK ("credential_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "recovery_regeneration_challenges_attempts" CHECK ("attempt_count" BETWEEN 0 AND 5),
    CONSTRAINT "recovery_regeneration_challenges_code_expiry" CHECK ("expires_at" = "created_at" + INTERVAL '10 minutes'),
    CONSTRAINT "recovery_regeneration_challenges_proof_state" CHECK (
        ("proof_digest" IS NULL AND "proof_issued_at" IS NULL AND "proof_expires_at" IS NULL AND "proof_consumed_at" IS NULL)
        OR (
            "proof_digest" IS NOT NULL AND "proof_digest" ~ '^[a-f0-9]{64}$'
            AND "proof_issued_at" IS NOT NULL AND "proof_expires_at" IS NOT NULL
            AND "proof_issued_at" >= "created_at" AND "proof_issued_at" < "expires_at"
            AND "proof_expires_at" = "proof_issued_at" + INTERVAL '5 minutes'
            AND ("proof_consumed_at" IS NULL OR ("proof_consumed_at" >= "proof_issued_at" AND "proof_consumed_at" < "proof_expires_at"))
        )
    )
);

CREATE INDEX "recovery_regeneration_challenges_session_time_idx"
    ON "recovery_regeneration_challenges"("session_id", "created_at");

CREATE TABLE "recovery_regeneration_resend_events" (
    "id" UUID NOT NULL,
    "challenge_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "reserved_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "recovery_regeneration_resend_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recovery_regeneration_resend_events_challenge_id_fkey" FOREIGN KEY ("challenge_id")
        REFERENCES "recovery_regeneration_challenges"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "recovery_regeneration_resends_request_key" UNIQUE ("challenge_id", "request_id")
);

CREATE INDEX "recovery_regeneration_resends_challenge_time_idx"
    ON "recovery_regeneration_resend_events"("challenge_id", "reserved_at");

COMMIT;
