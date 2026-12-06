CREATE TYPE "LoginResendStatus" AS ENUM ('RESERVED', 'SENDING', 'PROVIDER_ACCEPTED', 'PROVIDER_FAILED');

CREATE TABLE "login_resend_events" (
    "id" UUID NOT NULL,
    "challenge_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "reserved_at" TIMESTAMPTZ(3) NOT NULL,
    "code_digest" CHAR(64) NOT NULL,
    "status" "LoginResendStatus" NOT NULL DEFAULT 'RESERVED',
    CONSTRAINT "login_resend_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "login_resend_events_code_digest_format" CHECK ("code_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "login_resend_events_challenge_id_fkey" FOREIGN KEY ("challenge_id")
        REFERENCES "login_challenges"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "login_resend_events_challenge_id_request_id_key" ON "login_resend_events"("challenge_id", "request_id");
CREATE INDEX "login_resend_events_challenge_id_reserved_at_idx" ON "login_resend_events"("challenge_id", "reserved_at");

CREATE FUNCTION "guard_login_resend_event"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."challenge_id" IS DISTINCT FROM OLD."challenge_id"
       OR NEW."request_id" IS DISTINCT FROM OLD."request_id"
       OR NEW."reserved_at" IS DISTINCT FROM OLD."reserved_at"
       OR NEW."code_digest" IS DISTINCT FROM OLD."code_digest"
       OR (NEW."status" <> OLD."status" AND NOT (
            (OLD."status" = 'RESERVED' AND NEW."status" = 'SENDING')
            OR (OLD."status" = 'SENDING' AND NEW."status" IN ('PROVIDER_ACCEPTED', 'PROVIDER_FAILED'))
       )) THEN
        RAISE EXCEPTION 'invalid login resend event transition' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "login_resend_events_guard" BEFORE UPDATE ON "login_resend_events"
    FOR EACH ROW EXECUTE FUNCTION "guard_login_resend_event"();
