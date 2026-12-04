CREATE TABLE "login_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_digest" CHAR(64) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    CONSTRAINT "login_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "login_challenges_digest_format" CHECK ("code_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "login_challenges_attempt_limit" CHECK ("attempt_count" BETWEEN 0 AND 5),
    CONSTRAINT "login_challenges_expiry_after_creation" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "login_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "login_challenges_user_id_created_at_idx" ON "login_challenges"("user_id", "created_at");
CREATE INDEX "login_challenges_expires_at_idx" ON "login_challenges"("expires_at");
