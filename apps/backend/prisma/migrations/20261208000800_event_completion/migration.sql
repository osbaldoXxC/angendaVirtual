ALTER TABLE events ADD COLUMN completed_at TIMESTAMPTZ(3);
ALTER TABLE events ADD COLUMN completed_by_id UUID REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE events ADD CONSTRAINT events_completion_shape CHECK ((completed_at IS NULL) = (completed_by_id IS NULL));
