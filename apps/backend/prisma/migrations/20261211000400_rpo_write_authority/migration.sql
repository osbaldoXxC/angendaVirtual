CREATE TABLE "rpo_write_authority" (
  "singleton" BOOLEAN NOT NULL DEFAULT TRUE PRIMARY KEY CHECK ("singleton" = TRUE),
  "generation" BIGINT NOT NULL DEFAULT 0 CHECK ("generation" >= 0),
  "revoked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "rpo_write_authority" ("singleton") VALUES (TRUE);
