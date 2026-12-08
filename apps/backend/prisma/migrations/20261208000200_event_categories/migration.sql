ALTER TABLE events ADD CONSTRAINT events_id_calendar_unique UNIQUE (id, calendar_id);
ALTER TABLE agenda_catalog_entries ADD CONSTRAINT agenda_catalog_id_calendar_kind_unique UNIQUE (id, calendar_id, kind);
CREATE TABLE event_categories (
  event_id UUID NOT NULL,
  calendar_id UUID NOT NULL,
  category_id UUID NOT NULL,
  category_kind "AgendaCatalogKind" NOT NULL DEFAULT 'CATEGORY' CHECK (category_kind = 'CATEGORY'),
  PRIMARY KEY (event_id, category_id),
  FOREIGN KEY (event_id, calendar_id) REFERENCES events (id, calendar_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (category_id, calendar_id, category_kind) REFERENCES agenda_catalog_entries (id, calendar_id, kind) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX event_categories_category_idx ON event_categories (category_id, event_id);
