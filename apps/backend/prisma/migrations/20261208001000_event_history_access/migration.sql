CREATE TABLE event_history_access (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  event_revision INTEGER NOT NULL,
  link_id UUID NOT NULL REFERENCES owner_assistant_links(id) ON DELETE RESTRICT,
  link_revision INTEGER NOT NULL,
  PRIMARY KEY (event_id, event_revision, link_id, link_revision)
);

CREATE FUNCTION record_event_history_access() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND ((OLD.visibility = 'SHARED' AND NEW.visibility = 'PRIVATE') OR NEW.deleted_at IS NOT NULL) THEN
    DELETE FROM event_history_access WHERE event_id = NEW.id;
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

CREATE TRIGGER events_history_access_insert
AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION record_event_history_access();
CREATE TRIGGER events_history_access_update
AFTER UPDATE OF revision ON events FOR EACH ROW
WHEN (OLD.revision IS DISTINCT FROM NEW.revision)
EXECUTE FUNCTION record_event_history_access();
