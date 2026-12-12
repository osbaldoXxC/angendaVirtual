CREATE TABLE "ml_coordinator" (
  "singleton" BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK ("singleton" = TRUE),
  "generation" BIGINT NOT NULL DEFAULT 0 CHECK ("generation" >= 0),
  "active_job_id" UUID
);
INSERT INTO "ml_coordinator" ("singleton") VALUES (TRUE);

CREATE TABLE "ml_jobs" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "session_id" UUID NOT NULL REFERENCES "auth_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('NLU', 'STT')),
  "status" TEXT NOT NULL CHECK ("status" IN ('WAITING', 'RUNNING', 'CANCEL_REQUESTED', 'STOP_REQUIRED', 'CANCELLED', 'EXPIRED', 'SUCCEEDED', 'FAILED')),
  "admitted_at" TIMESTAMPTZ(3) NOT NULL,
  "wait_until" TIMESTAMPTZ(3) NOT NULL,
  "started_at" TIMESTAMPTZ(3),
  "execution_until" TIMESTAMPTZ(3),
  "terminal_at" TIMESTAMPTZ(3),
  "generation" BIGINT,
  "execution_digest" CHAR(64),
  CHECK ("wait_until" = "admitted_at" + INTERVAL '60 seconds'),
  CHECK (("started_at" IS NULL AND "execution_until" IS NULL AND "generation" IS NULL AND "execution_digest" IS NULL)
      OR ("started_at" IS NOT NULL AND "execution_until" IS NOT NULL AND "execution_until" = "started_at" + INTERVAL '60 seconds' AND "generation" IS NOT NULL AND "execution_digest" IS NOT NULL AND "execution_digest" ~ '^[a-f0-9]{64}$')),
  CHECK ("status" NOT IN ('RUNNING', 'CANCEL_REQUESTED', 'STOP_REQUIRED', 'SUCCEEDED', 'FAILED') OR "started_at" IS NOT NULL),
  CHECK ("status" <> 'WAITING' OR "started_at" IS NULL),
  CHECK (("status" IN ('CANCELLED', 'EXPIRED', 'SUCCEEDED', 'FAILED')) = ("terminal_at" IS NOT NULL))
);
ALTER TABLE "ml_coordinator" ADD CONSTRAINT "ml_coordinator_active_job_fkey"
  FOREIGN KEY ("active_job_id") REFERENCES "ml_jobs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE UNIQUE INDEX "ml_jobs_one_active" ON "ml_jobs" ((TRUE)) WHERE "status" IN ('RUNNING', 'CANCEL_REQUESTED', 'STOP_REQUIRED');
CREATE INDEX "ml_jobs_status_wait_until_idx" ON "ml_jobs" ("status", "wait_until");
CREATE INDEX "ml_jobs_user_id_status_wait_until_idx" ON "ml_jobs" ("user_id", "status", "wait_until");
