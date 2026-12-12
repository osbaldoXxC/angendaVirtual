-- Draft migration: apply only through the migration gate.
CREATE TABLE identity_admission_locks (
  bucket_digest CHAR(64) PRIMARY KEY CHECK (bucket_digest ~ '^[a-f0-9]{64}$')
);
CREATE TABLE identity_admission_events (
  id UUID PRIMARY KEY,
  bucket_digest CHAR(64) NOT NULL REFERENCES identity_admission_locks(bucket_digest) ON DELETE RESTRICT,
  occurred_at TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX identity_admission_events_bucket_time_idx ON identity_admission_events(bucket_digest, occurred_at);
CREATE TABLE identity_admission_receipts (
  request_digest CHAR(64) PRIMARY KEY CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  fingerprint CHAR(64) NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  occurred_at TIMESTAMPTZ(3) NOT NULL
);
