WITH scoped AS MATERIALIZED (
  SELECT id, revoked_at
  FROM push_devices
  WHERE id = :'row'::uuid AND user_id = :'owner'::uuid
    AND session_id = :'session'::uuid AND device_id = :'device'::uuid
  FOR UPDATE
), prior_audit AS (
  SELECT id, push_device_id, actor_id, operation, occurred_at
  FROM push_device_audit
  WHERE id = :'audit'::uuid
), removed AS (
  UPDATE push_devices
  SET revoked_at = to_timestamp(:'revokedMs'::numeric / 1000),
      token_digest = NULL, token_ciphertext = NULL, token_nonce = NULL, token_tag = NULL
  WHERE id IN (SELECT id FROM scoped WHERE revoked_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM prior_audit)
  RETURNING id, user_id, revoked_at
), logged AS (
  INSERT INTO push_device_audit(id, push_device_id, actor_id, operation, occurred_at)
  SELECT :'audit'::uuid, id, user_id, 'REVOKE', revoked_at
  FROM removed
  RETURNING id
)
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM logged) THEN 'apply'
  WHEN EXISTS (
    SELECT 1
    FROM scoped AS d JOIN prior_audit AS a ON a.push_device_id = d.id
    WHERE d.revoked_at = to_timestamp(:'revokedMs'::numeric / 1000)
      AND a.actor_id = :'owner'::uuid AND a.operation = 'REVOKE'
      AND a.occurred_at = d.revoked_at
  ) THEN 'already'
  ELSE 'deny'
END;
