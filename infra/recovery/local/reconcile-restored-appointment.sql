-- Local containment rehearsal, invoked with a verified journal in isolation.
WITH event AS (
  SELECT :'owner'::uuid AS owner_id, :'appointment'::uuid AS appointment_id,
         :'baseVersion'::integer AS base_version,
         to_timestamp(:'deletedMs'::numeric / 1000) AS deleted_at,
         :'audit'::uuid AS audit_id, :'assignment'::uuid AS assignment_id,
         :'assignmentAudit'::uuid AS assignment_audit_id,
         :'reminder'::uuid AS reminder_id,
         :'request'::uuid AS request_key, :'requestDigest'::text AS request_digest
), appointment AS MATERIALIZED (
  SELECT a.* FROM timed_appointments AS a JOIN event AS e
    ON a.id = e.appointment_id AND a.owner_id = e.owner_id
  FOR UPDATE OF a
), assignments AS MATERIALIZED (
  SELECT a.id, a.removed_at, a.completed_at
  FROM appointment_assignments AS a JOIN appointment AS t
    ON a.owner_id = t.owner_id AND a.appointment_id = t.id
  WHERE a.removed_at IS NULL OR a.id = (SELECT assignment_id FROM event)
  ORDER BY a.id FOR UPDATE OF a
), reminders AS MATERIALIZED (
  SELECT r.id, r.cancelled_at AS scheduled_cancelled, r.processed_at,
         o.id AS outbox_id, o.cancelled_at AS outbox_cancelled,
         o.dispatched_at, o.delivery_attempted_at
  FROM scheduled_reminders AS r JOIN appointment AS a
    ON r.appointment_id = a.id AND r.owner_id = a.owner_id
  JOIN reminder_outbox AS o ON o.reminder_id = r.id
  ORDER BY r.id FOR UPDATE OF r, o
), matching_reminder AS (
  SELECT 1 FROM event AS e JOIN reminders AS r ON r.id = e.reminder_id
  WHERE (
    SELECT count(*) FROM scheduled_reminders AS sr JOIN appointment AS a
      ON sr.owner_id = a.owner_id AND sr.appointment_id = a.id
  ) = 1
), eligible AS (
  SELECT e.* FROM event AS e CROSS JOIN appointment AS a
  WHERE a.version = e.base_version AND a.deleted_at IS NULL
    AND a.starts_at > e.deleted_at AND a.cancelled_at IS NULL AND a.completed_at IS NULL
    AND (SELECT count(*) FROM assignments WHERE removed_at IS NULL) = 1
    AND EXISTS (SELECT 1 FROM assignments WHERE id = e.assignment_id
                AND removed_at IS NULL AND completed_at IS NULL)
    AND EXISTS (SELECT 1 FROM matching_reminder)
    AND NOT EXISTS (
      SELECT 1 FROM appointment_change_requests AS c
      WHERE c.appointment_id = a.id AND c.owner_id = a.owner_id
        AND c.status = 'PENDING' AND c.expires_at > e.deleted_at
    )
    AND NOT EXISTS (
      SELECT 1 FROM reminders
      WHERE dispatched_at IS NULL AND outbox_cancelled IS NULL
        AND delivery_attempted_at IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM timed_appointment_audit WHERE id = e.audit_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM appointment_assignment_audit WHERE id = e.assignment_audit_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM timed_appointment_mutation_receipts AS r
      WHERE r.owner_id = e.owner_id AND r.request_key = e.request_key
    )
    AND NOT EXISTS (
      SELECT 1 FROM timed_appointment_revisions AS r
      WHERE r.appointment_id = a.id AND r.version = e.base_version + 1
    )
), removed AS (
  UPDATE timed_appointments AS a
  SET deleted_at = e.deleted_at, visibility = 'PRIVATE', version = a.version + 1
  FROM eligible AS e WHERE a.id = e.appointment_id AND a.owner_id = e.owner_id
  RETURNING a.*
), unassigned AS (
  UPDATE appointment_assignments AS a SET removed_at = t.deleted_at
  FROM removed AS t, event AS e
  WHERE a.id = e.assignment_id AND a.appointment_id = t.id AND a.owner_id = t.owner_id
  RETURNING a.id, a.owner_id, a.removed_at
), assignment_audited AS (
  INSERT INTO appointment_assignment_audit(id, assignment_id, actor_id, operation, occurred_at)
  SELECT e.assignment_audit_id, a.id, a.owner_id, 'REMOVE_ON_DELETE', a.removed_at
  FROM unassigned AS a CROSS JOIN event AS e
), outbox_cancelled AS (
  UPDATE reminder_outbox AS o SET cancelled_at = t.deleted_at
  FROM removed AS t, reminders AS r
  WHERE o.id = r.outbox_id AND r.dispatched_at IS NULL AND r.outbox_cancelled IS NULL
), scheduled_cancelled AS (
  UPDATE scheduled_reminders AS r SET cancelled_at = t.deleted_at
  FROM removed AS t, reminders AS locked
  WHERE r.id = locked.id AND locked.processed_at IS NULL AND locked.scheduled_cancelled IS NULL
), audited AS (
  INSERT INTO timed_appointment_audit(id, appointment_id, owner_id, actor_id, operation, occurred_at)
  SELECT e.audit_id, a.id, a.owner_id, a.owner_id, 'DELETE', a.deleted_at
  FROM removed AS a CROSS JOIN event AS e
), receipt AS (
  INSERT INTO timed_appointment_mutation_receipts (
    owner_id, request_key, appointment_id, operation, payload_digest, result_version
  )
  SELECT a.owner_id, e.request_key, a.id, 'DELETE', e.request_digest, a.version
  FROM removed AS a CROSS JOIN event AS e
), revision AS (
  INSERT INTO timed_appointment_revisions (
    appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot
  )
  SELECT id, owner_id, version, owner_id, 'DELETE', deleted_at, to_jsonb(a)
  FROM removed AS a
)
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM removed) THEN 'apply'
  WHEN EXISTS (
    SELECT 1 FROM appointment AS a CROSS JOIN event AS e
    JOIN timed_appointment_audit AS log ON log.id = e.audit_id
    JOIN appointment_assignment_audit AS assignment_log ON assignment_log.id = e.assignment_audit_id
    JOIN timed_appointment_mutation_receipts AS r ON r.request_key = e.request_key AND r.owner_id = e.owner_id
    JOIN timed_appointment_revisions AS v ON v.appointment_id = e.appointment_id
       AND v.version = e.base_version + 1
    WHERE a.deleted_at = e.deleted_at AND a.visibility = 'PRIVATE' AND a.version = e.base_version + 1
      AND log.appointment_id = a.id AND log.owner_id = a.owner_id AND log.actor_id = a.owner_id
      AND log.operation = 'DELETE' AND log.occurred_at = e.deleted_at
      AND assignment_log.assignment_id = e.assignment_id AND assignment_log.actor_id = a.owner_id
      AND assignment_log.operation = 'REMOVE_ON_DELETE' AND assignment_log.occurred_at = e.deleted_at
      AND r.appointment_id = a.id AND r.operation = 'DELETE'
      AND r.payload_digest = e.request_digest AND r.result_version = a.version
      AND v.owner_id = a.owner_id AND v.actor_id = a.owner_id
      AND v.operation = 'DELETE' AND v.occurred_at = e.deleted_at AND v.snapshot = to_jsonb(a)
      AND EXISTS (SELECT 1 FROM assignments WHERE id = e.assignment_id AND removed_at = e.deleted_at)
      AND NOT EXISTS (SELECT 1 FROM assignments WHERE removed_at IS NULL)
      AND EXISTS (SELECT 1 FROM matching_reminder)
      AND NOT EXISTS (
        SELECT 1 FROM reminders
        WHERE (processed_at IS NULL AND scheduled_cancelled IS NULL)
           OR (dispatched_at IS NULL AND outbox_cancelled IS NULL)
      )
  ) THEN 'already'
  ELSE 'deny'
END;
