-- Draft migration: apply only through the migration gate.
CREATE UNIQUE INDEX auth_sessions_id_user_id_key ON auth_sessions(id, user_id);
CREATE TABLE push_devices (
  id UUID PRIMARY KEY, user_id UUID NOT NULL, session_id UUID NOT NULL, device_id UUID NOT NULL,
  token_digest CHAR(64), token_ciphertext BYTEA, token_nonce BYTEA, token_tag BYTEA,
  consented_at TIMESTAMPTZ(3) NOT NULL, revoked_at TIMESTAMPTZ(3),
  FOREIGN KEY (session_id, user_id) REFERENCES auth_sessions(id, user_id) ON DELETE RESTRICT,
  CHECK ((revoked_at IS NULL AND token_digest IS NOT NULL AND token_digest ~ '^[a-f0-9]{64}$' AND token_ciphertext IS NOT NULL AND token_nonce IS NOT NULL AND octet_length(token_nonce) = 12 AND token_tag IS NOT NULL AND octet_length(token_tag) = 16)
    OR (revoked_at IS NOT NULL AND token_digest IS NULL AND token_ciphertext IS NULL AND token_nonce IS NULL AND token_tag IS NULL))
);
CREATE UNIQUE INDEX push_devices_active_token_key ON push_devices(token_digest) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX push_devices_active_session_device_key ON push_devices(session_id, device_id) WHERE revoked_at IS NULL;
CREATE TABLE push_device_receipts (
  user_id UUID NOT NULL, session_id UUID NOT NULL, request_key UUID NOT NULL, payload_digest CHAR(64) NOT NULL,
  push_device_id UUID NOT NULL REFERENCES push_devices(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, session_id, request_key),
  FOREIGN KEY (session_id, user_id) REFERENCES auth_sessions(id, user_id) ON DELETE RESTRICT
);
CREATE TABLE push_device_audit (
  id UUID PRIMARY KEY, push_device_id UUID NOT NULL REFERENCES push_devices(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation TEXT NOT NULL CHECK (operation IN ('REGISTER', 'REVOKE')), occurred_at TIMESTAMPTZ(3) NOT NULL
);
-- Covers logout, remote revocation, refresh replay and bulk session revocation.
CREATE FUNCTION revoke_push_on_session_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    UPDATE push_devices SET revoked_at = NEW.revoked_at, token_digest = NULL, token_ciphertext = NULL, token_nonce = NULL, token_tag = NULL
    WHERE session_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER push_device_session_revocation AFTER UPDATE OF revoked_at ON auth_sessions
  FOR EACH ROW EXECUTE FUNCTION revoke_push_on_session_revocation();
