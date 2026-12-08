ALTER TABLE agenda_catalog_entries ADD COLUMN retired_at TIMESTAMPTZ(3);
ALTER TABLE agenda_catalog_changes ADD COLUMN action TEXT CHECK (action IN ('CREATED', 'RENAMED', 'RETIRED', 'RESTORED'));
DROP INDEX agenda_catalog_name_per_calendar_kind;
CREATE UNIQUE INDEX agenda_catalog_name_per_calendar_kind ON agenda_catalog_entries (calendar_id, kind, lower(name)) WHERE retired_at IS NULL;
