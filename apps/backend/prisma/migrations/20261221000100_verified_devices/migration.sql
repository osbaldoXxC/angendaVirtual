BEGIN;
CREATE TABLE verified_devices (
  digest CHAR(64) PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  user_id UUID NOT NULL REFERENCES user_credentials(user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'mobile')),
  expires_at TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(expires_at))
);
CREATE INDEX verified_devices_user_id_expires_at_idx ON verified_devices(user_id, expires_at);
CREATE FUNCTION forget_devices_after_credential_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM verified_devices WHERE user_id=OLD.user_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_verified_devices AFTER UPDATE OF password_hash, local_part, domain_ascii ON user_credentials
FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.local_part IS DISTINCT FROM NEW.local_part OR OLD.domain_ascii IS DISTINCT FROM NEW.domain_ascii)
EXECUTE FUNCTION forget_devices_after_credential_change();
COMMIT;
