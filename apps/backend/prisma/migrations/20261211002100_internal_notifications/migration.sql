-- Draft migration: apply only through the migration gate.
CREATE TABLE internal_notifications (
  id UUID PRIMARY KEY,
  recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  change_request_id UUID NOT NULL UNIQUE REFERENCES appointment_change_requests(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind TEXT NOT NULL CHECK (kind = 'CHANGE_REQUEST_CREATED'),
  created_at TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX internal_notifications_recipient_id_id_idx ON internal_notifications(recipient_id, id);

-- A durable intent only; no worker or provider delivery is implied.
CREATE TABLE internal_notification_outbox (
  notification_id UUID PRIMARY KEY REFERENCES internal_notifications(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at TIMESTAMPTZ(3) NOT NULL
);
