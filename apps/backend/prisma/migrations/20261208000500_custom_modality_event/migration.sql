ALTER TABLE events ADD COLUMN custom_modality_id UUID;
ALTER TABLE events ADD COLUMN custom_modality_kind "AgendaCatalogKind";
ALTER TABLE events ADD COLUMN custom_modality_name TEXT;
ALTER TABLE events ADD CONSTRAINT events_custom_modality_shape CHECK (
  (modality = 'CUSTOM' AND custom_modality_id IS NOT NULL AND custom_modality_kind IS NOT NULL AND custom_modality_kind = 'MODALITY' AND custom_modality_name IS NOT NULL AND length(btrim(custom_modality_name)) > 0)
  OR (modality <> 'CUSTOM' AND custom_modality_id IS NULL AND custom_modality_kind IS NULL AND custom_modality_name IS NULL)
);
ALTER TABLE events ADD CONSTRAINT events_custom_modality_owner_fk FOREIGN KEY (custom_modality_id, calendar_id, custom_modality_kind) REFERENCES agenda_catalog_entries (id, calendar_id, kind) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX events_custom_modality_idx ON events (custom_modality_id, id);
