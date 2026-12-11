-- Draft migration; coordinate its ordering and names with the final integration.
ALTER TABLE event_assignments ADD COLUMN assignee_link_id uuid,
  ADD COLUMN assignee_link_revision integer,
  ADD CONSTRAINT assignment_link_epoch_pair CHECK (
    (assignee_link_id IS NULL AND assignee_link_revision IS NULL) OR
    (assignee_link_id IS NOT NULL AND assignee_link_revision IS NOT NULL AND assignee_link_revision > 0)),
  ADD CONSTRAINT assignment_link_epoch_fk FOREIGN KEY (assignee_link_id)
    REFERENCES owner_assistant_links(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE event_acknowledgements (
  assignment_id uuid NOT NULL REFERENCES event_assignments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  acknowledged_at timestamptz(3) NOT NULL,
  PRIMARY KEY (assignment_id, revision)
);


CREATE TABLE assignment_changes (
  assignment_id uuid NOT NULL,
  event_id uuid NOT NULL,
  event_revision integer NOT NULL CHECK (event_revision > 0),
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  occurred_at timestamptz(3) NOT NULL,
  PRIMARY KEY (assignment_id, event_revision)
);

-- Persistence for the cancellation authorities. Ordinary writers and dispatchers
-- must use the same calendar -> link -> event lock order and revalidate access.
CREATE TABLE event_change_requests (
 id uuid PRIMARY KEY,
 event_id uuid NOT NULL,
 calendar_id uuid NOT NULL,
 requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 link_id uuid NOT NULL REFERENCES owner_assistant_links(id) ON DELETE RESTRICT,
 link_revision integer NOT NULL CHECK (link_revision > 0),
 base_revision integer NOT NULL CHECK (base_revision > 0),
 action text NOT NULL CHECK (action IN ('UPDATE', 'RESCHEDULE', 'CANCEL', 'DELETE_REQUEST', 'REASSIGN')),
 payload jsonb NOT NULL,
 status text NOT NULL CHECK (status IN ('PENDING', 'CANCELLED', 'REJECTED', 'APPROVED', 'EXPIRED', 'WITHDRAWN', 'STALE')),
 created_at timestamptz(3) NOT NULL,
 expires_at timestamptz(3) NOT NULL,
 resolved_at timestamptz(3),
 resolution_reason text,
 FOREIGN KEY (event_id, calendar_id) REFERENCES events(id, calendar_id) ON DELETE RESTRICT,
 CHECK (expires_at = created_at + interval '168 hours')
);
CREATE INDEX event_change_requests_link_pending ON event_change_requests(link_id, link_revision) WHERE status = 'PENDING';

CREATE TABLE reminder_recipients (
 assignment_id uuid PRIMARY KEY REFERENCES event_assignments(id) ON DELETE RESTRICT,
 event_id uuid NOT NULL,
 calendar_id uuid NOT NULL,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK (status IN ('AWAITING_CONFIRMATION', 'CONFIRMED', 'CANCELLED')),
 created_at timestamptz(3) NOT NULL,
 changed_at timestamptz(3) NOT NULL,
 FOREIGN KEY (event_id, calendar_id) REFERENCES events(id, calendar_id) ON DELETE RESTRICT
);
CREATE TABLE scheduled_reminders (
 id uuid PRIMARY KEY,
 assignment_id uuid NOT NULL REFERENCES reminder_recipients(assignment_id) ON DELETE RESTRICT,
 send_at timestamptz(3) NOT NULL,
 status text NOT NULL CHECK (status IN ('PENDING', 'CANCELLED', 'EXPIRED', 'SENT')),
 changed_at timestamptz(3) NOT NULL
);
CREATE TABLE collaboration_notices (
 id uuid PRIMARY KEY,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 event_id uuid NOT NULL,
 kind text NOT NULL CHECK (kind IN ('ACCESS_CHANGED')),
 created_at timestamptz(3) NOT NULL,
 read_at timestamptz(3)
);

