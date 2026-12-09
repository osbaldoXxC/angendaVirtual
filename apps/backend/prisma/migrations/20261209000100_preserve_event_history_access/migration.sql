-- Keep the original grant as evidence while preventing it from becoming active
-- again after a later sharing or restoration of the event.
ALTER TABLE event_history_access
  ADD COLUMN revoked_at_event_revision INTEGER,
  ADD CONSTRAINT event_history_access_revocation_revision CHECK (
    revoked_at_event_revision IS NULL OR revoked_at_event_revision > event_revision
  );

CREATE OR REPLACE FUNCTION record_event_history_access() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND ((OLD.visibility = 'SHARED' AND NEW.visibility = 'PRIVATE') OR NEW.deleted_at IS NOT NULL) THEN
    UPDATE event_history_access
    SET revoked_at_event_revision = NEW.revision
    WHERE event_id = NEW.id AND revoked_at_event_revision IS NULL;
  END IF;
  IF NEW.visibility = 'SHARED' AND NEW.deleted_at IS NULL THEN
    INSERT INTO event_history_access (event_id, event_revision, link_id, link_revision)
    SELECT NEW.id, NEW.revision, active_links.id, active_links.revision
    FROM (
      SELECT l.id, l.revision
      FROM owner_assistant_links l
      JOIN calendars c ON c.owner_id = l.owner_id
      WHERE c.id = NEW.calendar_id AND l.status = 'ACTIVE'
      FOR SHARE OF l
    ) active_links
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
