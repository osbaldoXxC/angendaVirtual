BEGIN;

ALTER TABLE "login_challenges"
ADD COLUMN "issuance_ip_digest" CHAR(64),
ADD CONSTRAINT "login_challenges_issuance_ip_digest_format"
    CHECK ("issuance_ip_digest" IS NULL OR "issuance_ip_digest" ~ '^[a-f0-9]{64}$');

CREATE INDEX "login_challenges_issuance_ip_digest_created_at_idx"
    ON "login_challenges"("issuance_ip_digest", "created_at");

COMMIT;
