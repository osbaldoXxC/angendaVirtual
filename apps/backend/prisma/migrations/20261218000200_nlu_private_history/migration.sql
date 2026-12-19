BEGIN;

CREATE TABLE nlu_history_conversations (
  id UUID PRIMARY KEY,
  actor_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  link_revision INTEGER,
  title TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT nlu_history_conversations_actor_fkey
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT nlu_history_conversations_owner_fkey
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT nlu_history_conversations_scope_check
    CHECK (
      (actor_id = owner_id AND link_revision IS NULL)
      OR (actor_id <> owner_id AND link_revision IS NOT NULL AND link_revision >= 1)
    ),
  CONSTRAINT nlu_history_conversations_title_check
    CHECK (title IS NULL OR length(btrim(title)) > 0),
  CONSTRAINT nlu_history_conversations_revision_check CHECK (revision >= 1)
);

CREATE INDEX nlu_history_conversations_scope_idx
  ON nlu_history_conversations(actor_id, owner_id);
CREATE INDEX nlu_history_conversations_owner_idx
  ON nlu_history_conversations(owner_id);

CREATE TABLE nlu_history_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
  expires_at TIMESTAMPTZ(3) NOT NULL DEFAULT (statement_timestamp() + INTERVAL '720 hours'),
  CONSTRAINT nlu_history_messages_conversation_fkey
    FOREIGN KEY (conversation_id) REFERENCES nlu_history_conversations(id)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT nlu_history_messages_role_check CHECK (role IN ('user', 'assistant')),
  CONSTRAINT nlu_history_messages_content_check CHECK (length(btrim(content)) > 0),
  CONSTRAINT nlu_history_messages_retention_check
    CHECK (
      isfinite(created_at) AND isfinite(expires_at)
      AND expires_at = created_at + INTERVAL '720 hours'
    )
);

CREATE INDEX nlu_history_messages_conversation_order_idx
  ON nlu_history_messages(conversation_id, created_at, id);
CREATE INDEX nlu_history_messages_expiry_idx
  ON nlu_history_messages(expires_at);

COMMIT;
