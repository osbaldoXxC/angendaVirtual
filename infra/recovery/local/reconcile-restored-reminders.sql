
WITH candidates AS MATERIALIZED (
  SELECT r.id, r.due_at, r.cancelled_at, o.dispatched_at, o.delivery_attempted_at
  FROM scheduled_reminders r
  JOIN reminder_outbox o ON o.reminder_id = r.id AND o.id = r.id
  WHERE r.owner_id = :'owner'::uuid AND r.recipient_id = :'owner'::uuid
    AND r.appointment_id = :'appointment'::uuid
    AND r.id IN (:'expired'::uuid, :'uncertain'::uuid)
  FOR UPDATE OF r, o
), valid AS (
  SELECT count(*) = 2
    AND count(*) FILTER (
      WHERE id = :'expired'::uuid
        AND due_at = to_timestamp(:'expiredDueMs'::numeric / 1000)
        AND due_at <= to_timestamp(:'restoredMs'::numeric / 1000)
        AND dispatched_at IS NULL AND delivery_attempted_at IS NULL
    ) = 1
    AND count(*) FILTER (
      WHERE id = :'uncertain'::uuid
        AND due_at > to_timestamp(:'restoredMs'::numeric / 1000)
        AND cancelled_at IS NULL AND dispatched_at IS NULL
        AND (delivery_attempted_at IS NULL OR
             delivery_attempted_at = to_timestamp(:'attemptedMs'::numeric / 1000))
        AND :'attemptedMs'::bigint <= :'restoredMs'::bigint
    ) = 1 AS matched
  FROM candidates
), expired_reminder AS (
  UPDATE scheduled_reminders
  SET cancelled_at = to_timestamp(:'restoredMs'::numeric / 1000)
  WHERE id = :'expired'::uuid AND cancelled_at IS NULL
    AND (SELECT matched FROM valid)
  RETURNING id
), reconciled_outbox AS (
  UPDATE reminder_outbox
  SET cancelled_at = CASE WHEN id = :'expired'::uuid
                          THEN to_timestamp(:'restoredMs'::numeric / 1000)
                          ELSE cancelled_at END,
      delivery_attempted_at = CASE WHEN id = :'uncertain'::uuid
                                   THEN to_timestamp(:'attemptedMs'::numeric / 1000)
                                   ELSE delivery_attempted_at END,
      reservation_digest = NULL, reservation_session_id = NULL,
      reserved_at = NULL, reserved_until = NULL
  WHERE (SELECT matched FROM valid) AND (
    (id = :'expired'::uuid AND cancelled_at IS NULL) OR
    (id = :'uncertain'::uuid AND delivery_attempted_at IS NULL)
  )
  RETURNING id
)
SELECT (SELECT matched::text FROM valid) || '|' ||
       (SELECT count(*) FROM expired_reminder) || '|' ||
       (SELECT count(*) FROM reconciled_outbox);
