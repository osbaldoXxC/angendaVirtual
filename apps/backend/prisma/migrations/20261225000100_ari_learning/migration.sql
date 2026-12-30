BEGIN;
CREATE TABLE ari_learning_preferences (
  account_id UUID PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  generation UUID NOT NULL,
  rebuild_required BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT ari_learning_preferences_account_fkey FOREIGN KEY (account_id)
    REFERENCES users(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TABLE ari_learning_signals (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL,
  deduplication_id UUID NOT NULL,
  session_id UUID NOT NULL,
  hour SMALLINT NOT NULL CHECK (hour BETWEEN 1 AND 12),
  period TEXT NOT NULL CHECK (period IN ('am', 'pm')),
  CONSTRAINT ari_learning_signals_account_fkey FOREIGN KEY (account_id)
    REFERENCES ari_learning_preferences(account_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT ari_learning_signals_dedup_key UNIQUE (account_id, deduplication_id),
  CONSTRAINT ari_learning_signals_session_context_key UNIQUE (account_id, session_id, hour)
);
CREATE INDEX ari_learning_signals_context_idx ON ari_learning_signals(account_id, hour, id);
COMMIT;
