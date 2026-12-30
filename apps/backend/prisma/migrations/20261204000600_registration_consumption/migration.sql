ALTER TABLE "registration_reservations" ADD COLUMN "consumed_at" TIMESTAMPTZ(3);
ALTER TABLE "registration_reservations" ADD CONSTRAINT "registration_reservations_consumed_time"
    CHECK ("consumed_at" IS NULL OR (isfinite("consumed_at")
        AND "consumed_at" >= "created_at" AND "consumed_at" < "expires_at"));
CREATE OR REPLACE FUNCTION "guard_registration_reservation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."local_part" <> OLD."local_part"
       OR NEW."domain_ascii" <> OLD."domain_ascii"
       OR NEW."created_at" <> OLD."created_at" OR NEW."expires_at" <> OLD."expires_at"
       OR NEW."attempt_count" < OLD."attempt_count"
       OR (OLD."consumed_at" IS NOT NULL AND NEW."consumed_at" IS DISTINCT FROM OLD."consumed_at") THEN
        RAISE EXCEPTION 'registration identity, expiry, attempts and consumption cannot be reset' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
