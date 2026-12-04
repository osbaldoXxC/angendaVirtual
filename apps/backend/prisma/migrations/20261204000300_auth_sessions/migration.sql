CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "refresh_family_id" UUID NOT NULL,
    "device_label" TEXT,
    "access_token_digest" CHAR(64) NOT NULL,
    "access_issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "access_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "auth_sessions_refresh_family_id_key" UNIQUE ("refresh_family_id"),
    CONSTRAINT "auth_sessions_access_digest_format" CHECK ("access_token_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "auth_sessions_access_expiry" CHECK ("access_expires_at" > "access_issued_at" AND "access_expires_at" <= "access_issued_at" + INTERVAL '15 minutes'),
    CONSTRAINT "auth_sessions_absolute_expiry" CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + INTERVAL '30 days'),
    CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "auth_sessions_user_id_expires_at_revoked_at_idx"
    ON "auth_sessions"("user_id", "expires_at", "revoked_at");

CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumed_at" TIMESTAMPTZ(3),
    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "refresh_tokens_digest_key" UNIQUE ("digest"),
    CONSTRAINT "refresh_tokens_digest_format" CHECK ("digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "refresh_tokens_session_id_created_at_idx"
    ON "refresh_tokens"("session_id", "created_at");
CREATE UNIQUE INDEX "refresh_tokens_one_unconsumed_per_session_key"
    ON "refresh_tokens"("session_id") WHERE "consumed_at" IS NULL;
