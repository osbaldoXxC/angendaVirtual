-- Draft only; preserve actor and link generation for idempotent delegated creation.
CREATE TABLE delegated_appointment_requests (
  owner_id UUID NOT NULL,
  assistant_id UUID NOT NULL,
  request_key UUID NOT NULL,
  link_revision INTEGER NOT NULL CHECK (link_revision > 0),
  payload_digest CHAR(64) NOT NULL,
  appointment_id UUID NOT NULL,
  PRIMARY KEY (owner_id, assistant_id, request_key),
  FOREIGN KEY (owner_id, assistant_id) REFERENCES owner_assistant_links(owner_id, assistant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (appointment_id, owner_id) REFERENCES timed_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
