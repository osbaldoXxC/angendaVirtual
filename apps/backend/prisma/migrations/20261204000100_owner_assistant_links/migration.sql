CREATE TYPE "LinkStatus" AS ENUM ('ACTIVE', 'REVOKED');
CREATE TABLE "owner_assistant_links" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "assistant_id" UUID NOT NULL,
    "status" "LinkStatus" NOT NULL,
    "revision" INTEGER NOT NULL,
    CONSTRAINT "owner_assistant_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "owner_assistant_links_distinct_users" CHECK ("owner_id" <> "assistant_id"),
    CONSTRAINT "owner_assistant_links_positive_revision" CHECK ("revision" > 0),
    CONSTRAINT "owner_assistant_links_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "owner_assistant_links_assistant_id_fkey" FOREIGN KEY ("assistant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "owner_assistant_links_owner_id_assistant_id_key"
    ON "owner_assistant_links"("owner_id", "assistant_id");
-- Every update must explicitly advance the permission revision exactly once.
CREATE FUNCTION "check_link_revision"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."id" <> OLD."id" OR NEW."owner_id" <> OLD."owner_id"
       OR NEW."assistant_id" <> OLD."assistant_id" THEN
        RAISE EXCEPTION 'link identity is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW."revision"::bigint <> OLD."revision"::bigint + 1 THEN
        RAISE EXCEPTION 'link revision must increase by one' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "owner_assistant_links_revision_guard"
    BEFORE UPDATE ON "owner_assistant_links"
    FOR EACH ROW EXECUTE FUNCTION "check_link_revision"();
