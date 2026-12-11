CREATE TABLE reminder_drafts (
  event_id uuid PRIMARY KEY,
  calendar_id uuid NOT NULL,
  event_revision integer NOT NULL CHECK (event_revision > 0),
  offsets_minutes integer[] NOT NULL CHECK (cardinality(offsets_minutes) <= 20),
  FOREIGN KEY (event_id, calendar_id) REFERENCES events (id, calendar_id) ON DELETE CASCADE
);
