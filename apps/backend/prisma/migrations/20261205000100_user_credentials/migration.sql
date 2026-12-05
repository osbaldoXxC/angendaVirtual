-- Existing A03 users remain valid fixtures without an authentication credential.
CREATE TABLE "user_credentials" (
  "user_id" UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "local_part" TEXT COLLATE "C" NOT NULL,
  "domain_ascii" TEXT COLLATE "C" NOT NULL,
  "password_hash" TEXT NOT NULL,
  "verified_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "user_credentials_identity" CHECK (
    length("local_part") > 0 AND length("domain_ascii") > 0
    AND octet_length("domain_ascii") = length("domain_ascii")
    AND "domain_ascii" = lower("domain_ascii" COLLATE "C")
  ),
  CONSTRAINT "user_credentials_password_phc" CHECK (
    "password_hash" ~ '^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
  ),
  CONSTRAINT "user_credentials_verified_at" CHECK (isfinite("verified_at"))
);
CREATE UNIQUE INDEX "user_credentials_local_part_domain_ascii_key"
  ON "user_credentials"("local_part", "domain_ascii");
