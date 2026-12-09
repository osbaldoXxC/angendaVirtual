CREATE TABLE "session_security_audit" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_session_id" UUID,
    "action" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "session_security_audit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "session_security_audit_action_check" CHECK ("action" IN (
      'ISSUED', 'REPLACED', 'LOGOUT', 'REMOTE_REVOKE', 'REFRESH_REPLAY', 'ACCOUNT_REVOCATION'
    )),
    CONSTRAINT "session_security_audit_actor_check" CHECK (
      "actor_session_id" IS NULL OR "actor_user_id" IS NOT NULL
    )
);

CREATE INDEX "session_security_audit_owner_time_idx"
  ON "session_security_audit" ("owner_id", "occurred_at");
