#!/bin/bash
set -euo pipefail
export PGDATABASE=agenda_test
export PGUSER=agenda_test
sql() { psql -X -A -t -v ON_ERROR_STOP=1 "$@"; }
sql -c "CREATE TABLE custody_fixture (id integer PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp()); INSERT INTO custody_fixture(id) VALUES (1);"
pg_basebackup -D /evidence/base -X stream --checkpoint=fast --no-password
chmod -R g+rX /evidence/base
sql -c 'SELECT pg_switch_wal()' > /dev/null
sql -c "INSERT INTO custody_fixture(id) VALUES (2);"
point=$(sql -c "WITH marker AS MATERIALIZED (SELECT pg_create_restore_point('agenda_t029_custody') AS lsn) SELECT lsn, pg_walfile_name(lsn) FROM marker;")
read -r lsn segment <<< "${point/|/ }"
test "${#segment}" -eq 24
test ! -e "/evidence/base/pg_wal/$segment"
sql -c 'SELECT pg_switch_wal()' > /dev/null
for _ in $(seq 1 45); do
    if [ -s "/evidence/wal/$segment" ] && [ "$(sql -c 'SELECT last_archived_wal FROM pg_stat_archiver')" = "$segment" ]; then break; fi
    sleep 1
done
pg_waldump -p /evidence/wal --rmgr=XLOG "$segment" | grep -F 'RESTORE_POINT agenda_t029_custody'
sql -c "INSERT INTO custody_fixture(id) VALUES (3);"
system_id=$(sql -c 'SELECT system_identifier FROM pg_control_system()')
point_utc=$(sql -c "SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') FROM custody_fixture WHERE id = 2")
manifest_digest=$(sha256sum /evidence/base/backup_manifest | cut -d' ' -f1)
wal_digest=$(sha256sum "/evidence/wal/$segment" | cut -d' ' -f1)
printf '%s %s %s %s %s\n' "$segment" "$lsn" "$manifest_digest" "$wal_digest" "$system_id" > /evidence/receipt
chmod g+r /evidence/receipt
printf 'CUSTODY_SOURCE arch=%s system=%s segment=%s lsn=%s marker_utc=%s\n' "$(uname -m)" "$system_id" "$segment" "$lsn" "$point_utc"
