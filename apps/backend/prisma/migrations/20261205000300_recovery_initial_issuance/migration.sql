BEGIN;

ALTER TABLE "users"
ADD COLUMN "recovery_initial_issued_at" TIMESTAMPTZ(3);

UPDATE "users" AS account
SET "recovery_initial_issued_at" = history."first_issued_at"
FROM (
    SELECT "user_id", MIN("created_at") AS "first_issued_at"
    FROM "recovery_codes"
    GROUP BY "user_id"
) AS history
WHERE account."id" = history."user_id";

COMMIT;
