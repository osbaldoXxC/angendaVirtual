ALTER TABLE "timed_appointments" ADD COLUMN "visibility_epoch" INTEGER NOT NULL DEFAULT 1 CHECK ("visibility_epoch" > 0);
CREATE FUNCTION "guard_appointment_visibility_epoch"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."visibility" IS DISTINCT FROM OLD."visibility" THEN
    NEW."visibility_epoch" := OLD."visibility_epoch" + 1;
  ELSIF NEW."visibility_epoch" <> OLD."visibility_epoch" THEN
    RAISE EXCEPTION 'visibility epoch cannot be changed directly' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "appointment_visibility_epoch_guard" BEFORE UPDATE ON "timed_appointments"
  FOR EACH ROW EXECUTE FUNCTION "guard_appointment_visibility_epoch"();

CREATE TABLE "appointment_comments" (
  "id" UUID PRIMARY KEY,
  "owner_id" UUID NOT NULL,
  "appointment_id" UUID NOT NULL,
  "author_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "visibility_epoch" INTEGER NOT NULL CHECK ("visibility_epoch" > 0),
  "body" TEXT NOT NULL,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  "deleted_at" TIMESTAMPTZ(3),
  FOREIGN KEY ("appointment_id", "owner_id") REFERENCES "timed_appointments"("id", "owner_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "appointment_comments_owner_id_appointment_id_id_idx" ON "appointment_comments" ("owner_id", "appointment_id", "id");
CREATE TABLE "appointment_comment_audience" (
  "comment_id" UUID NOT NULL REFERENCES "appointment_comments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "assistant_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "link_revision" INTEGER NOT NULL CHECK ("link_revision" > 0),
  PRIMARY KEY ("comment_id", "assistant_id", "link_revision")
);
CREATE TABLE "appointment_comment_revisions" (
  "comment_id" UUID NOT NULL REFERENCES "appointment_comments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "body" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("comment_id", "version")
);
CREATE TABLE "appointment_comment_audit" (
  "id" UUID PRIMARY KEY,
  "comment_id" UUID NOT NULL REFERENCES "appointment_comments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('CREATE', 'EDIT', 'DELETE')),
  "occurred_at" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "appointment_comment_audit_comment_id_idx" ON "appointment_comment_audit" ("comment_id");
CREATE TABLE "appointment_comment_receipts" (
  "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "request_key" UUID NOT NULL,
  "comment_id" UUID NOT NULL REFERENCES "appointment_comments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('CREATE', 'EDIT', 'DELETE')),
  "payload_digest" CHAR(64) NOT NULL CHECK ("payload_digest" ~ '^[a-f0-9]{64}$'),
  "result_version" INTEGER NOT NULL CHECK ("result_version" > 0),
  PRIMARY KEY ("actor_id", "request_key")
);
