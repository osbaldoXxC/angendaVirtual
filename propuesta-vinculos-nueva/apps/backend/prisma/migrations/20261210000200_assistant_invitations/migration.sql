CREATE TABLE assistant_invitations (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  local_part TEXT NOT NULL,
  domain_ascii TEXT NOT NULL,
  token_digest CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ(3) NOT NULL,
  expires_at TIMESTAMPTZ(3) NOT NULL,
  consumed_at TIMESTAMPTZ(3),
  revoked_at TIMESTAMPTZ(3),
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX assistant_invitations_owner_idx ON assistant_invitations(owner_id, created_at);

CREATE TABLE assistant_link_audit (
  id UUID PRIMARY KEY,
  link_id UUID NOT NULL REFERENCES owner_assistant_links(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  link_revision INTEGER NOT NULL CHECK (link_revision > 0),
  action TEXT NOT NULL CHECK (action IN ('ACCEPTED', 'REACTIVATED')),
  occurred_at TIMESTAMPTZ(3) NOT NULL
);
