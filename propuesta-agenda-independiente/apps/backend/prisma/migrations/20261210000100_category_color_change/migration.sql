ALTER TABLE agenda_catalog_changes
  DROP CONSTRAINT agenda_catalog_changes_action_check;
ALTER TABLE agenda_catalog_changes
  ADD CONSTRAINT agenda_catalog_changes_action_check
  CHECK (action IN ('CREATED', 'RENAMED', 'RETIRED', 'RESTORED', 'COLOR_CHANGED'));
