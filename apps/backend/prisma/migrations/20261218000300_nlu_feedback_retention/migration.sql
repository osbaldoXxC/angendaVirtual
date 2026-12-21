BEGIN;

CREATE TABLE nlu_feedback (
  job_id UUID PRIMARY KEY,
  actor_id UUID NOT NULL,
  rating TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
  expires_at TIMESTAMPTZ(3) NOT NULL DEFAULT (statement_timestamp() + INTERVAL '720 hours'),
  CONSTRAINT nlu_feedback_actor_fkey FOREIGN KEY (actor_id) REFERENCES users(id)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT nlu_feedback_rating_check CHECK (rating IN ('positive', 'negative')),
  CONSTRAINT nlu_feedback_reason_check CHECK (reason IN ('accuracy', 'completeness', 'clarity')),
  CONSTRAINT nlu_feedback_retention_check CHECK (
    isfinite(created_at) AND isfinite(expires_at)
    AND expires_at = created_at + INTERVAL '720 hours'
  )
);

CREATE INDEX nlu_feedback_actor_idx ON nlu_feedback(actor_id);
CREATE INDEX nlu_feedback_expiry_idx ON nlu_feedback(expires_at, job_id);

COMMIT;
