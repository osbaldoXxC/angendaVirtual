BEGIN;
ALTER TABLE appointment_color_preferences
  DROP CONSTRAINT appointment_color_preferences_check;
ALTER TABLE appointment_color_preferences ADD CONSTRAINT appointment_color_preferences_check CHECK (CASE
  WHEN timed_id IS NOT NULL THEN civil_id IS NULL AND target = timed_id::text
  WHEN civil_id IS NOT NULL THEN target = civil_id::text
  ELSE target IN ('timed', 'shared', 'civil', 'urgent', 'visual-accent', 'visual-wash')
END);
ALTER TABLE appointment_color_preferences ADD CONSTRAINT appointment_color_visual_wash_check
  CHECK (target <> 'visual-wash' OR color ~ '^#00000[0-9a-c]$');
COMMIT;
