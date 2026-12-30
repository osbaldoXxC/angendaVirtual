ALTER TABLE "registration_reservations" ADD COLUMN "code_expires_at" TIMESTAMPTZ(3);
UPDATE "registration_reservations" SET "code_expires_at" = "expires_at";
ALTER TABLE "registration_reservations" ALTER COLUMN "code_expires_at" SET NOT NULL;
ALTER TABLE "registration_reservations" ADD CONSTRAINT "registration_reservations_code_expiry"
    CHECK (isfinite("code_expires_at") AND "code_expires_at" >= "created_at"
        AND "code_expires_at" <= "expires_at"
        AND ("consumed_at" IS NULL OR "consumed_at" < "code_expires_at"));
