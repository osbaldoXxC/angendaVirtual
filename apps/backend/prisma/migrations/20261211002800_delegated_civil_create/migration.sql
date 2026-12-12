-- Draft only. The actor and link revision protect idempotent delegated creation.
CREATE TABLE delegated_civil_appointment_requests (
  owner_id UUID NOT NULL,
  assistant_id UUID NOT NULL,
  request_key UUID NOT NULL,
  link_revision INTEGER NOT NULL CHECK (link_revision > 0),
  payload_digest CHAR(64) NOT NULL,
  appointment_id UUID NOT NULL,
  PRIMARY KEY (owner_id, assistant_id, request_key),
  FOREIGN KEY (owner_id, assistant_id) REFERENCES owner_assistant_links(owner_id, assistant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (appointment_id, owner_id) REFERENCES civil_appointments(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
