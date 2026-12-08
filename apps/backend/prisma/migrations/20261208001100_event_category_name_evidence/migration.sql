ALTER TABLE event_categories
  ADD COLUMN name_at_revision TEXT,
  ADD COLUMN catalog_revision_at_revision INTEGER,
  ADD CONSTRAINT event_categories_name_evidence_pair CHECK (
    (name_at_revision IS NULL AND catalog_revision_at_revision IS NULL) OR
    (name_at_revision IS NOT NULL AND catalog_revision_at_revision IS NOT NULL AND catalog_revision_at_revision > 0)
  );

CREATE FUNCTION event_category_record_name() RETURNS trigger AS $$
BEGIN
  SELECT name, revision INTO NEW.name_at_revision, NEW.catalog_revision_at_revision
  FROM agenda_catalog_entries
  WHERE id = NEW.category_id AND calendar_id = NEW.calendar_id AND kind = NEW.category_kind;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER event_category_name_on_insert
BEFORE INSERT ON event_categories FOR EACH ROW EXECUTE FUNCTION event_category_record_name();

CREATE FUNCTION event_categories_refresh_names() RETURNS trigger AS $$
BEGIN
  UPDATE event_categories ec
  SET name_at_revision = c.name, catalog_revision_at_revision = c.revision
  FROM agenda_catalog_entries c
  WHERE ec.event_id = NEW.id AND c.id = ec.category_id
    AND c.calendar_id = ec.calendar_id AND c.kind = ec.category_kind;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER event_categories_name_on_revision
AFTER UPDATE OF revision ON events FOR EACH ROW
WHEN (OLD.revision IS DISTINCT FROM NEW.revision)
EXECUTE FUNCTION event_categories_refresh_names();
