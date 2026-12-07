ALTER TABLE "events"
  ADD COLUMN "deleted_at" TIMESTAMPTZ(3),
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(3);

CREATE TYPE "EventOperation" AS ENUM ('CREATED', 'EDITED', 'CANCELLED', 'DELETED', 'RESTORED');

CREATE TABLE "event_changes" (
  "event_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "operation" "EventOperation" NOT NULL,
  "actor_id" UUID NOT NULL,
  "link_id" UUID,
  "link_revision" INTEGER,
  "occurred_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("event_id", "revision"),
  CONSTRAINT "event_changes_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "event_changes_link_provenance" CHECK (
    ("link_id" IS NULL AND "link_revision" IS NULL)
      OR ("link_id" IS NOT NULL AND "link_revision" IS NOT NULL AND "link_revision" > 0)
  )
);

CREATE TABLE "event_revision_snapshots" (
  "event_id" UUID NOT NULL REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "revision" INTEGER NOT NULL,
  "content" JSONB NOT NULL,
  PRIMARY KEY ("event_id", "revision"),
  CONSTRAINT "event_revision_snapshots_revision_positive" CHECK ("revision" > 0)
);
