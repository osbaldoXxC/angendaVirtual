CREATE TABLE "assistant_invitations" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "local_part" TEXT NOT NULL,
  "domain_ascii" TEXT NOT NULL,
  "token_digest" CHAR(64) NOT NULL UNIQUE CHECK ("token_digest" ~ '^[a-f0-9]{64}$'),
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "consumed_at" TIMESTAMPTZ(3),
  "revoked_at" TIMESTAMPTZ(3),
  CHECK ("expires_at" = "created_at" + INTERVAL '48 hours'),
  CHECK ("consumed_at" IS NULL OR ("consumed_at" >= "created_at" AND "consumed_at" < "expires_at")),
  CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
);
CREATE INDEX "assistant_invitations_owner_id_expires_at_idx" ON "assistant_invitations"("owner_id", "expires_at");

CREATE TABLE "assistant_link_audit" (
  "id" UUID PRIMARY KEY,
  "link_id" UUID NOT NULL REFERENCES "owner_assistant_links"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL,
  "occurred_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "assistant_link_audit_link_id_occurred_at_idx" ON "assistant_link_audit"("link_id", "occurred_at");
