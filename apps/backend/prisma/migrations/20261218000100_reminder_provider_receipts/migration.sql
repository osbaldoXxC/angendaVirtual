BEGIN;

ALTER TABLE reminder_delivery_attempts
  ADD COLUMN provider_ticket_id TEXT,
  ADD COLUMN receipt_status TEXT,
  ADD COLUMN receipt_checked_at TIMESTAMPTZ(3),
  ADD CONSTRAINT attempt_receipt_matches_acceptance CHECK (
    (provider_ticket_id IS NULL AND receipt_status IS NULL AND receipt_checked_at IS NULL)
    OR (
      outcome = 'accepted' AND provider_ticket_id IS NOT NULL
      AND octet_length(provider_ticket_id) BETWEEN 1 AND 256
      AND provider_ticket_id COLLATE "C" ~ '^[A-Za-z0-9_-]+$'
      AND receipt_status IS NOT NULL
      AND receipt_status IN ('pending', 'uncertain', 'provider-accepted', 'rejected')
      AND (
        (receipt_checked_at IS NULL AND receipt_status = 'pending')
        OR (receipt_checked_at IS NOT NULL AND isfinite(receipt_checked_at) AND receipt_checked_at >= attempted_at)
      )
    )
  );

CREATE UNIQUE INDEX attempt_provider_ticket_key
  ON reminder_delivery_attempts(provider_scope, provider_ticket_id);

COMMIT;
