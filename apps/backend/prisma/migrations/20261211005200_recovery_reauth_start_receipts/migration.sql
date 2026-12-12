-- Durable request identity only. Password, OTP and proof are never stored here.
CREATE TABLE recovery_reauth_start_receipts (
  session_id UUID NOT NULL REFERENCES auth_sessions(id) ON DELETE RESTRICT,
  request_id UUID NOT NULL,
  challenge_id UUID NOT NULL UNIQUE REFERENCES recovery_regeneration_challenges(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (session_id, request_id)
);
