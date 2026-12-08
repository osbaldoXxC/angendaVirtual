CREATE TYPE "AgendaCatalogKind" AS ENUM ('CATEGORY', 'MODALITY');

CREATE TABLE "agenda_catalog_entries" (
  "id" UUID PRIMARY KEY,
  "calendar_id" UUID NOT NULL REFERENCES "calendars"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kind" "AgendaCatalogKind" NOT NULL,
  "name" TEXT NOT NULL CHECK (length(btrim("name")) > 0),
  "color" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  CONSTRAINT "agenda_catalog_color_matches_kind" CHECK (
    ("kind" = 'CATEGORY' AND "color" IS NOT NULL AND length(btrim("color")) > 0)
      OR ("kind" = 'MODALITY' AND "color" IS NULL)
  )
);

CREATE UNIQUE INDEX "agenda_catalog_name_per_calendar_kind"
  ON "agenda_catalog_entries" ("calendar_id", "kind", lower("name"));

CREATE TABLE "agenda_catalog_changes" (
  "entry_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "calendar_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "link_id" UUID,
  "link_revision" INTEGER,
  "occurred_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("entry_id", "revision"),
  CONSTRAINT "agenda_catalog_change_link_provenance" CHECK (
    ("link_id" IS NULL AND "link_revision" IS NULL)
      OR ("link_id" IS NOT NULL AND "link_revision" IS NOT NULL AND "link_revision" > 0)
  )
);
