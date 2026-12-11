CREATE TABLE assistant_link_revocations (
  id UUID PRIMARY KEY,
  link_id UUID NOT NULL REFERENCES owner_assistant_links(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_revision INTEGER NOT NULL CHECK (previous_revision > 0),
  occurred_at TIMESTAMPTZ(3) NOT NULL,
  UNIQUE (link_id, previous_revision)
);
