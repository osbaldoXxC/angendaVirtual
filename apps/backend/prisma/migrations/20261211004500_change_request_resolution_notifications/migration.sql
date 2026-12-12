-- Retain one neutral notification per request and event. No delivery is implied.
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_change_request_id_key;
ALTER TABLE internal_notifications DROP CONSTRAINT internal_notifications_kind_check;
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_kind_check
  CHECK (kind IN ('CHANGE_REQUEST_CREATED', 'CHANGE_REQUEST_REJECTED', 'CHANGE_REQUEST_WITHDRAWN'));
ALTER TABLE internal_notifications ADD CONSTRAINT internal_notifications_request_kind_key
  UNIQUE (change_request_id, kind);
