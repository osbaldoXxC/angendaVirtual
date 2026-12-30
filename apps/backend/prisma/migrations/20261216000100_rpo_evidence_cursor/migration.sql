ALTER TABLE "rpo_write_authority"
  ADD COLUMN "evidence_epoch" VARCHAR(128),
  ADD COLUMN "evidence_sequence" BIGINT,
  ADD COLUMN "evidence_recoverable_at_ms" BIGINT,
  ADD COLUMN "evidence_digest" CHAR(64),
  ADD COLUMN "evidence_deadline_ms" BIGINT,
  ADD CONSTRAINT "rpo_evidence_cursor_check" CHECK (
    num_nonnulls("evidence_epoch", "evidence_sequence", "evidence_recoverable_at_ms") IN (0, 3)
    AND ("evidence_epoch" IS NULL OR "evidence_epoch" ~ '^[A-Za-z0-9._-]{1,128}$')
    AND ("evidence_sequence" IS NULL OR "evidence_sequence" > 0)
    AND ("evidence_recoverable_at_ms" IS NULL OR
         "evidence_recoverable_at_ms" BETWEEN 0 AND 8640000000000000)
  ),
  ADD CONSTRAINT "rpo_evidence_binding_check" CHECK (
    num_nonnulls("evidence_digest", "evidence_deadline_ms") = 0
    OR (
      "evidence_epoch" IS NOT NULL
      AND "evidence_digest" IS NOT NULL
      AND "evidence_digest" ~ '^[0-9a-f]{64}$'
      AND "evidence_deadline_ms" IS NOT NULL
      AND "evidence_deadline_ms" > "evidence_recoverable_at_ms"
      AND "evidence_deadline_ms" <= 8640000000000000
    )
  );
