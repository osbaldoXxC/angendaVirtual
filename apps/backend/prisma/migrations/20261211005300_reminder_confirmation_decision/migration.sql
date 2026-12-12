ALTER TABLE assignment_reminder_confirmations ADD COLUMN decision TEXT;
-- Existing confirmed records were created only by the CONFIGURE flow.
UPDATE assignment_reminder_confirmations SET decision = 'CONFIGURE' WHERE confirmed_at IS NOT NULL;
ALTER TABLE assignment_reminder_confirmations ADD CONSTRAINT assignment_reminder_confirmation_decision_check
  CHECK ((confirmed_at IS NULL AND decision IS NULL) OR (confirmed_at IS NOT NULL AND decision IS NOT NULL AND decision IN ('CONFIGURE', 'NONE')));
