CREATE TABLE "agenda_catalog_name_history" (
  "entry_id" UUID NOT NULL REFERENCES "agenda_catalog_entries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "name" TEXT NOT NULL CHECK (length(btrim("name")) > 0),
  PRIMARY KEY ("entry_id", "revision")
);
