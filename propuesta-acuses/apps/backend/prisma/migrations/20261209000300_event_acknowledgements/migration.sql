ALTER TABLE "event_assignments"
  ADD COLUMN "assignee_link_id" UUID,
  ADD COLUMN "assignee_link_revision" INTEGER,
  ADD CONSTRAINT "event_assignments_link_epoch_pair" CHECK (
    ("assignee_link_id" IS NULL AND "assignee_link_revision" IS NULL) OR
    ("assignee_link_id" IS NOT NULL AND "assignee_link_revision" IS NOT NULL AND "assignee_link_revision" > 0)
  ),
  ADD CONSTRAINT "event_assignments_link_fkey" FOREIGN KEY ("assignee_link_id")
    REFERENCES "owner_assistant_links"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "event_acknowledgements" (
  "assignment_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "acknowledged_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "event_acknowledgements_pkey" PRIMARY KEY ("assignment_id", "revision"),
  CONSTRAINT "event_acknowledgements_assignment_fkey" FOREIGN KEY ("assignment_id")
    REFERENCES "event_assignments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
