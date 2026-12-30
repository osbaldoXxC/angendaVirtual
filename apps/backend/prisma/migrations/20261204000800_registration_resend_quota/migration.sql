CREATE TYPE "RegistrationResendStatus" AS ENUM ('RESERVED', 'PROVIDER_ACCEPTED', 'PROVIDER_FAILED');
-- Identity quota is independent of any expiring challenge.
CREATE TABLE "registration_resend_quotas" (
    "local_part" TEXT COLLATE "C" NOT NULL,
    "domain_ascii" TEXT COLLATE "C" NOT NULL,
    PRIMARY KEY ("local_part", "domain_ascii"),
    CHECK (length("local_part") > 0 AND length("domain_ascii") > 0
        AND octet_length("domain_ascii") = length("domain_ascii")
        AND "domain_ascii" = lower("domain_ascii" COLLATE "C"))
);
CREATE TABLE "registration_resend_events" (
    "id" UUID PRIMARY KEY,
    "local_part" TEXT COLLATE "C" NOT NULL,
    "domain_ascii" TEXT COLLATE "C" NOT NULL,
    "reserved_at" TIMESTAMPTZ(3) NOT NULL CHECK (isfinite("reserved_at")),
    "status" "RegistrationResendStatus" NOT NULL DEFAULT 'RESERVED',
    FOREIGN KEY ("local_part", "domain_ascii") REFERENCES "registration_resend_quotas"
        ("local_part", "domain_ascii") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "registration_resend_events_identity_time_idx"
    ON "registration_resend_events"("local_part", "domain_ascii", "reserved_at");
CREATE FUNCTION "guard_registration_resend_event"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."local_part" <> OLD."local_part"
       OR NEW."domain_ascii" <> OLD."domain_ascii" OR NEW."reserved_at" <> OLD."reserved_at"
       OR (OLD."status" <> 'RESERVED' AND NEW."status" <> OLD."status") THEN
        RAISE EXCEPTION 'resend reservation identity, time and final result are immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "registration_resend_events_guard"
    BEFORE UPDATE ON "registration_resend_events"
    FOR EACH ROW EXECUTE FUNCTION "guard_registration_resend_event"();
