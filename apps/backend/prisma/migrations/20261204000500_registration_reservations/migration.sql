-- A reservation is not a user and contains no password or session credential.
CREATE TABLE "registration_reservations" (
    "id" UUID PRIMARY KEY,
    "local_part" TEXT COLLATE "C" NOT NULL,
    "domain_ascii" TEXT COLLATE "C" NOT NULL,
    "code_digest" CHAR(64) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "registration_reservations_identity" CHECK (
        length("local_part") > 0 AND length("domain_ascii") > 0
        AND octet_length("domain_ascii") = length("domain_ascii")
        AND "domain_ascii" = lower("domain_ascii" COLLATE "C")
    ),
    CONSTRAINT "registration_reservations_digest" CHECK ("code_digest" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "registration_reservations_attempt_limit" CHECK ("attempt_count" BETWEEN 0 AND 5),
    CONSTRAINT "registration_reservations_ttl" CHECK (
        isfinite("created_at") AND isfinite("expires_at")
        AND "expires_at" = "created_at" + INTERVAL '24 hours'
    )
);
CREATE UNIQUE INDEX "registration_reservations_local_part_domain_ascii_key"
    ON "registration_reservations"("local_part", "domain_ascii");
CREATE INDEX "registration_reservations_expires_at_idx"
    ON "registration_reservations"("expires_at");
CREATE FUNCTION "guard_registration_reservation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."local_part" <> OLD."local_part"
       OR NEW."domain_ascii" <> OLD."domain_ascii"
       OR NEW."created_at" <> OLD."created_at" OR NEW."expires_at" <> OLD."expires_at"
       OR NEW."attempt_count" < OLD."attempt_count" THEN
        RAISE EXCEPTION 'registration identity, expiry and attempts cannot be reset' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "registration_reservations_guard"
    BEFORE UPDATE ON "registration_reservations"
    FOR EACH ROW EXECUTE FUNCTION "guard_registration_reservation"();
