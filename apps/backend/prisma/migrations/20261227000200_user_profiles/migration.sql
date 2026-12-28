BEGIN;
CREATE TABLE user_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  username varchar(24) NOT NULL CHECK (username COLLATE "C" ~ '^[a-z][a-z0-9_]{2,23}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  photo bytea,
  thumbnail bytea,
  CHECK ((photo IS NULL) = (thumbnail IS NULL)),
  CHECK (octet_length(photo) BETWEEN 1 AND 131072),
  CHECK (octet_length(thumbnail) BETWEEN 1 AND 16384)
);
CREATE UNIQUE INDEX user_profiles_username_key ON user_profiles(username);
COMMIT;
