-- Draft migration: apply only through the migration gate.
ALTER TABLE category_revisions DROP CONSTRAINT category_revisions_operation_check;
ALTER TABLE category_revisions ADD CONSTRAINT category_revisions_operation_check
  CHECK (operation IN ('CREATE', 'EDIT', 'RETIRE'));
