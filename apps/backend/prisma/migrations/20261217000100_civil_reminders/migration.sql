-- Additive only. Existing timed reminders retain their original relationships.
BEGIN;

CREATE TABLE civil_reminders (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  appointment_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  time_zone TEXT NOT NULL CHECK (length(btrim(time_zone)) BETWEEN 1 AND 100),
  due_at TIMESTAMPTZ(3) NOT NULL,
  confirmed_at TIMESTAMPTZ(3) NOT NULL,
  expired_at TIMESTAMPTZ(3),
  cancelled_at TIMESTAMPTZ(3),
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (isfinite(confirmed_at) AND isfinite(due_at) AND confirmed_at < due_at),
  CHECK (expired_at IS NULL OR (isfinite(expired_at) AND expired_at >= due_at)),
  CHECK (cancelled_at IS NULL OR (isfinite(cancelled_at) AND cancelled_at >= confirmed_at AND cancelled_at < due_at)),
  CHECK (num_nonnulls(expired_at, cancelled_at) <= 1)
);
CREATE UNIQUE INDEX civil_reminder_revision_due_key ON civil_reminders(owner_id, appointment_id, revision, due_at);
CREATE INDEX civil_reminder_pending_idx ON civil_reminders(owner_id, expired_at, cancelled_at, due_at);

CREATE TABLE reminder_delivery_attempts (
  idempotency_key UUID PRIMARY KEY,
  outbox_id UUID REFERENCES reminder_outbox(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  civil_reminder_id UUID REFERENCES civil_reminders(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  registration_id UUID NOT NULL REFERENCES push_devices(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  provider_scope TEXT NOT NULL CHECK (length(btrim(provider_scope)) BETWEEN 1 AND 256),
  attempted_at TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(attempted_at)),
  outcome TEXT NOT NULL CHECK (outcome IN ('uncertain', 'accepted', 'rejected')),
  CHECK (num_nonnulls(outbox_id, civil_reminder_id) = 1)
);
CREATE UNIQUE INDEX attempt_timed_destination_key ON reminder_delivery_attempts(outbox_id, registration_id);
CREATE UNIQUE INDEX attempt_civil_destination_key ON reminder_delivery_attempts(civil_reminder_id, registration_id);

COMMIT;
