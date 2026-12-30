ALTER TABLE assignment_reminder_confirmations DROP CONSTRAINT assignment_reminder_confirmation_decision_check;
ALTER TABLE assignment_reminder_confirmations ADD CONSTRAINT assignment_reminder_confirmation_decision_check
  CHECK ((confirmed_at IS NULL AND decision IS NULL) OR
    (confirmed_at IS NOT NULL AND decision IS NOT NULL AND decision IN ('CONFIGURE', 'NONE', 'KEEP')));
ALTER TABLE assignment_reminder_confirmations ADD COLUMN observed_reminders JSONB;
ALTER TABLE assignment_reminder_confirmations ADD CONSTRAINT assignment_reminder_observed_check
  CHECK ((decision = 'KEEP' AND observed_reminders IS NOT NULL AND jsonb_typeof(observed_reminders) = 'array' AND jsonb_array_length(observed_reminders) > 0)
    OR (decision IS DISTINCT FROM 'KEEP' AND observed_reminders IS NULL));
