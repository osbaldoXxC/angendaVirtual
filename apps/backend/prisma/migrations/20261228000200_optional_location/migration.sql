BEGIN;
-- Keep place non-null for existing API consumers, while allowing an unspecified location.
ALTER TABLE timed_appointments DROP CONSTRAINT timed_appointments_place_check;
ALTER TABLE timed_appointments DROP CONSTRAINT timed_appointments_address_check;
ALTER TABLE civil_appointments DROP CONSTRAINT civil_appointments_place_check;
ALTER TABLE civil_appointments DROP CONSTRAINT civil_appointments_check;
COMMIT;
