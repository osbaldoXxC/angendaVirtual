-- Persist only the identity of the challenge, never its code or mail body.
CREATE TABLE approval_start_receipts (
  session_id UUID NOT NULL REFERENCES auth_sessions(id) ON DELETE RESTRICT,
  request_key UUID NOT NULL,
  request_id UUID NOT NULL REFERENCES appointment_change_requests(id) ON DELETE RESTRICT,
  challenge_id UUID NOT NULL UNIQUE REFERENCES approval_challenges(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (session_id, request_key)
);
