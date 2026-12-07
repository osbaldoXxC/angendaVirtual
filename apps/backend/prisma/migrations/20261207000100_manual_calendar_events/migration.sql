CREATE TYPE "EventTimeKind" AS ENUM ('TIMED', 'DATE_ONLY', 'ALL_DAY');
CREATE TYPE "EventVisibility" AS ENUM ('PRIVATE', 'SHARED');
CREATE TYPE "EventPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "EventModality" AS ENUM ('IN_PERSON', 'VIRTUAL', 'PHONE');

CREATE TABLE "events" (
  "id" UUID PRIMARY KEY,
  "calendar_id" UUID NOT NULL REFERENCES "calendars"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_by_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_through_link_id" UUID REFERENCES "owner_assistant_links"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "created_through_link_revision" INTEGER,
  "title" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "location" TEXT NOT NULL,
  "address" TEXT,
  "visibility" "EventVisibility" NOT NULL,
  "priority" "EventPriority" NOT NULL DEFAULT 'NORMAL',
  "modality" "EventModality" NOT NULL DEFAULT 'IN_PERSON',
  "time_kind" "EventTimeKind" NOT NULL,
  "civil_date" DATE NOT NULL,
  "civil_end_exclusive" DATE,
  "time_zone" TEXT NOT NULL,
  "starts_at" TIMESTAMPTZ(3),
  "ends_at" TIMESTAMPTZ(3),
  "all_day_busy" BOOLEAN,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "events_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "events_input_required" CHECK (
    "title" ~ '[^[:space:]]' AND "reason" ~ '[^[:space:]]'
    AND "location" ~ '[^[:space:]]' AND "time_zone" ~ '[^[:space:]]'
    AND ("modality" <> 'IN_PERSON' OR COALESCE("address" ~ '[^[:space:]]', FALSE))
  ),
  CONSTRAINT "events_link_provenance" CHECK (
    ("created_through_link_id" IS NULL AND "created_through_link_revision" IS NULL)
    OR ("created_through_link_id" IS NOT NULL
        AND "created_through_link_revision" IS NOT NULL
        AND "created_through_link_revision" > 0)
  ),
  CONSTRAINT "events_time_shape" CHECK (
    ("time_kind" = 'TIMED' AND "starts_at" IS NOT NULL
      AND ("ends_at" IS NULL OR "ends_at" > "starts_at")
      AND "civil_end_exclusive" IS NULL AND "all_day_busy" IS NULL)
    OR ("time_kind" <> 'TIMED' AND "starts_at" IS NULL AND "ends_at" IS NULL
      AND ("civil_end_exclusive" IS NULL OR "civil_end_exclusive" > "civil_date")
      AND (("time_kind" = 'ALL_DAY') = ("all_day_busy" IS NOT NULL)))
  )
);

CREATE INDEX "events_calendar_id_civil_date_id_idx" ON "events"("calendar_id", "civil_date", "id");
