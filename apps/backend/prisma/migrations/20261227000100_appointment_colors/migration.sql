BEGIN;
CREATE TABLE appointment_color_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  target text NOT NULL,
  color text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  timed_id uuid,
  civil_id uuid,
  PRIMARY KEY (user_id, target),
  FOREIGN KEY (timed_id, user_id) REFERENCES timed_appointments(id, owner_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY (civil_id, user_id) REFERENCES civil_appointments(id, owner_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CHECK (CASE
    WHEN timed_id IS NOT NULL THEN civil_id IS NULL AND target = timed_id::text
    WHEN civil_id IS NOT NULL THEN target = civil_id::text
    ELSE target IN ('timed', 'shared', 'civil', 'urgent')
  END)
);
COMMIT;
