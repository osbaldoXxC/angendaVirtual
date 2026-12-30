-- Receipts preserve initial recipient selection and request idempotency.
CREATE TABLE initial_reminder_batches (
  owner_id UUID NOT NULL, request_key UUID NOT NULL, appointment_id UUID NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
  payload_digest CHAR(64) NOT NULL, recipients JSONB NOT NULL CHECK (jsonb_typeof(recipients) = 'array'), created_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (owner_id, request_key), UNIQUE (owner_id, appointment_id, revision),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT
);
