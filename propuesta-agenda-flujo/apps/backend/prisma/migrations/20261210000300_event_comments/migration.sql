CREATE TABLE event_comments (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  calendar_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  creation_event_revision integer NOT NULL CHECK (creation_event_revision > 0),
  body_event_revision integer NOT NULL CHECK (body_event_revision > 0),
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz(3) NOT NULL,
  deleted_at timestamptz(3),
  FOREIGN KEY (event_id, calendar_id) REFERENCES events(id, calendar_id) ON DELETE CASCADE
);
CREATE INDEX event_comments_event_idx ON event_comments(event_id, created_at, id);
CREATE TABLE event_comment_revisions (
  comment_id uuid NOT NULL REFERENCES event_comments(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  body text NOT NULL,
  changed_at timestamptz(3) NOT NULL,
  operation text NOT NULL CHECK (operation IN ('EDITED', 'DELETED')),
  PRIMARY KEY (comment_id, revision)
);

