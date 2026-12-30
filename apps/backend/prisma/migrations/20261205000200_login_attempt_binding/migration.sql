ALTER TABLE "login_challenges"
ADD COLUMN "attempt_digest" CHAR(64),
ADD CONSTRAINT "login_challenges_attempt_digest_format"
    CHECK ("attempt_digest" IS NULL OR "attempt_digest" ~ '^[a-f0-9]{64}$');

CREATE UNIQUE INDEX "login_challenges_attempt_digest_key" ON "login_challenges"("attempt_digest");
