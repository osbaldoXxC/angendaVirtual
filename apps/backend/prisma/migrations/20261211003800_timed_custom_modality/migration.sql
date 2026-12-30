-- Draft. Historical display names remain snapshots on appointments and revisions.
ALTER TABLE timed_appointments DROP CONSTRAINT IF EXISTS timed_appointments_modality_check;
ALTER TABLE timed_appointments ADD COLUMN custom_modality_id UUID;
ALTER TABLE timed_appointments ADD COLUMN custom_modality_name TEXT;
ALTER TABLE timed_appointments ADD CONSTRAINT timed_appointments_modality_check CHECK (modality IN ('IN_PERSON', 'VIRTUAL', 'PHONE', 'CUSTOM'));
ALTER TABLE timed_appointments ADD CONSTRAINT timed_appointments_custom_modality_check CHECK ((modality = 'CUSTOM' AND custom_modality_id IS NOT NULL AND custom_modality_name IS NOT NULL AND length(btrim(custom_modality_name)) > 0) OR (modality <> 'CUSTOM' AND custom_modality_id IS NULL AND custom_modality_name IS NULL));
ALTER TABLE timed_appointments ADD CONSTRAINT timed_appointments_custom_modality_fk FOREIGN KEY (custom_modality_id, owner_id) REFERENCES custom_modalities(id, owner_id) ON DELETE RESTRICT ON UPDATE RESTRICT;
