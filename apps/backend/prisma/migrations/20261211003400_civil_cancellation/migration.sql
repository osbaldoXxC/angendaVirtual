-- Draft: cancellation is independent from logical deletion and its retention window.
ALTER TABLE civil_appointments ADD COLUMN cancelled_at TIMESTAMPTZ(3);
ALTER TABLE civil_appointment_revisions DROP CONSTRAINT civil_appointment_revisions_operation_check;
ALTER TABLE civil_appointment_revisions ADD CONSTRAINT civil_appointment_revisions_operation_check CHECK (operation IN ('CREATE', 'EDIT', 'DELETE', 'RESTORE', 'CANCEL'));
