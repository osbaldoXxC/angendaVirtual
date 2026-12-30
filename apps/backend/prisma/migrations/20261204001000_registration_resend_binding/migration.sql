-- Legacy events remain countable but cannot be dispatched without a binding.
ALTER TABLE "registration_resend_events" ADD COLUMN "challenge_id" UUID,
    ADD COLUMN "code_digest" CHAR(64),
    ADD CONSTRAINT "registration_resend_events_binding" CHECK (
        ("challenge_id" IS NULL AND "code_digest" IS NULL)
        OR ("challenge_id" IS NOT NULL AND "code_digest" IS NOT NULL AND "code_digest" ~ '^[a-f0-9]{64}$')
    );
CREATE FUNCTION "guard_registration_resend_binding"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."challenge_id" IS DISTINCT FROM OLD."challenge_id"
       OR NEW."code_digest" IS DISTINCT FROM OLD."code_digest" THEN
        RAISE EXCEPTION 'resend binding is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "registration_resend_binding_guard" BEFORE UPDATE ON "registration_resend_events"
    FOR EACH ROW EXECUTE FUNCTION "guard_registration_resend_binding"();
