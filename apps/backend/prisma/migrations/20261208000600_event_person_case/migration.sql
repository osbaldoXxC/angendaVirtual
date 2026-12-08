ALTER TABLE events ADD COLUMN person_name TEXT;
ALTER TABLE events ADD COLUMN case_reference TEXT;
ALTER TABLE events ADD CONSTRAINT events_person_name_nonempty CHECK (person_name IS NULL OR person_name ~ '[^[:space:]]');
ALTER TABLE events ADD CONSTRAINT events_case_reference_nonempty CHECK (case_reference IS NULL OR case_reference ~ '[^[:space:]]');
