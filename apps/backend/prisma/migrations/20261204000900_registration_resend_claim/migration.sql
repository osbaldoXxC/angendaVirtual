ALTER TYPE "RegistrationResendStatus" ADD VALUE 'SENDING';
CREATE OR REPLACE FUNCTION "guard_registration_resend_event"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."local_part" <> OLD."local_part"
       OR NEW."domain_ascii" <> OLD."domain_ascii" OR NEW."reserved_at" <> OLD."reserved_at"
       OR (NEW."status" <> OLD."status" AND NOT (
            (OLD."status" = 'RESERVED' AND NEW."status" = 'SENDING')
            OR (OLD."status" = 'SENDING' AND NEW."status" IN ('PROVIDER_ACCEPTED', 'PROVIDER_FAILED'))
       )) THEN
        RAISE EXCEPTION 'invalid resend event transition' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
