-- One receipt per successful one-use OTP, scoped to the original session.
CREATE TABLE approval_receipts (
  owner_id UUID NOT NULL,
  session_id UUID NOT NULL,
  request_key UUID NOT NULL,
  request_id UUID NOT NULL REFERENCES appointment_change_requests(id) ON DELETE RESTRICT,
  challenge_id UUID NOT NULL REFERENCES approval_challenges(id) ON DELETE RESTRICT,
  code_digest CHAR(64) NOT NULL CHECK (code_digest ~ '^[a-f0-9]{64}$'),
  applied_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (session_id, request_key),
  UNIQUE (challenge_id),
  FOREIGN KEY (session_id, owner_id) REFERENCES auth_sessions(id, user_id) ON DELETE RESTRICT
);
