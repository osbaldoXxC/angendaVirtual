ALTER TABLE auth_sessions ADD COLUMN containment_action TEXT, ADD COLUMN containment_at TIMESTAMPTZ(3), ADD COLUMN containment_actor_user_id UUID, ADD COLUMN containment_actor_session_id UUID;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_containment_check CHECK (
  (containment_action IS NULL AND containment_at IS NULL AND containment_actor_user_id IS NULL AND containment_actor_session_id IS NULL)
  OR (containment_action IS NOT NULL AND containment_action IN ('LOGOUT', 'REMOTE_REVOKE', 'REFRESH_REPLAY') AND containment_at IS NOT NULL AND (containment_actor_session_id IS NULL OR containment_actor_user_id IS NOT NULL))
);
