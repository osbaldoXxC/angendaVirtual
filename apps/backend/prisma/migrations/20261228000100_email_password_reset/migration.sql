CREATE TABLE email_password_resets (
  user_id UUID PRIMARY KEY REFERENCES user_credentials(user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  id UUID NOT NULL UNIQUE,
  digest CHAR(64) NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  issued_at TIMESTAMPTZ(3) NOT NULL,
  expires_at TIMESTAMPTZ(3) NOT NULL CHECK (expires_at > issued_at),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);
