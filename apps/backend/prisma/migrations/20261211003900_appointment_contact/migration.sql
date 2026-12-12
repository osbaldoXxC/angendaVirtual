-- Draft: contact fields are inert text; no automatic navigation or dialing.
ALTER TABLE timed_appointments ADD COLUMN meeting_link TEXT, ADD COLUMN phone_number TEXT;
ALTER TABLE civil_appointments ADD COLUMN meeting_link TEXT, ADD COLUMN phone_number TEXT;
ALTER TABLE timed_appointments ADD CONSTRAINT timed_appointment_contact_check CHECK ((meeting_link IS NULL OR (modality = 'VIRTUAL' AND length(btrim(meeting_link)) BETWEEN 1 AND 4096)) AND (phone_number IS NULL OR (modality = 'PHONE' AND length(btrim(phone_number)) BETWEEN 1 AND 4096)));
ALTER TABLE civil_appointments ADD CONSTRAINT civil_appointment_contact_check CHECK ((meeting_link IS NULL OR (modality = 'VIRTUAL' AND length(btrim(meeting_link)) BETWEEN 1 AND 4096)) AND (phone_number IS NULL OR (modality = 'PHONE' AND length(btrim(phone_number)) BETWEEN 1 AND 4096)));
