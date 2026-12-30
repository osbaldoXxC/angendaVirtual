BEGIN;
LOCK TABLE timed_appointments, civil_appointments IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM timed_appointments WHERE viewer_links IS NOT NULL OR owner_reminders_revision IS NOT NULL)
    OR EXISTS (SELECT 1 FROM civil_appointments WHERE viewer_links IS NOT NULL) THEN
    RAISE EXCEPTION 'Migrate restricted shares and reminder choices before rollback';
  END IF;
END $$;
DROP FUNCTION agenda_viewer_allowed(jsonb, uuid, uuid);
ALTER TABLE civil_appointments DROP COLUMN viewer_links;
ALTER TABLE timed_appointments DROP COLUMN viewer_links, DROP COLUMN owner_reminders_revision;
COMMIT;
