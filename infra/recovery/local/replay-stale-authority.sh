#!/usr/bin/env bash
set -euo pipefail

export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/authority.XXXXXX)
export PGHOST="$work"
export PGPORT=55432
export PGDATABASE=postgres
export PGUSER=postgres

source_data="$work/source"
restored_data="$work/restored"
archive="$work/wal"
journal="$work/external"
source_log="$work/source.log"
restored_log="$work/restored.log"
mkdir "$archive" "$journal"

stop() {
    if pg_ctl -D "$1" status >/dev/null 2>&1; then
        pg_ctl -D "$1" -m fast -w stop >/dev/null
    fi
}
cleanup() {
    status=$?
    if [ "$status" -ne 0 ]; then
        tail -20 "$source_log" "$restored_log" 2>/dev/null >&2 || true
    fi
    stop "$restored_data"
    stop "$source_data"
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    pg_ctl -D "$1" -l "$2" -o "-c listen_addresses='' -k $work -p $PGPORT" -t 40 -w start >/dev/null
}

initdb -D "$source_data" --no-locale --auth=trust >/dev/null
cat >>"$source_data/postgresql.auto.conf" <<EOF
archive_mode = on
archive_command = 'cp %p $archive/%f'
EOF
start "$source_data" "$source_log"
createdb agenda_test
export PGDATABASE=agenda_test
sql -f /authority.sql >/dev/null

pg_basebackup -D "$work/base" -X stream --checkpoint=fast --no-password
pg_verifybackup "$work/base" >/dev/null
manifest_hash=$(sha256sum "$work/base/backup_manifest" | cut -d' ' -f1)
pg_switch() { sql -c 'SELECT pg_switch_wal()' >/dev/null; }
generation() { sql -c 'SELECT generation FROM rpo_write_authority WHERE singleton'; }
system_id() { sql -c 'SELECT system_identifier FROM pg_control_system()'; }
server_time() { sql -c 'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint'; }
timeline() { sql -c 'SELECT LEFT(pg_walfile_name(pg_current_wal_insert_lsn()), 8)'; }

pg_switch
original_id=$(system_id)
original_timeline=$(timeline)
original_generation=$(generation)
recoverable_at=$(server_time)
read -r restore_lsn restore_segment <<<"$(sql -c "
    WITH marker AS MATERIALIZED (SELECT pg_create_restore_point('authority_before_revocation') AS lsn)
    SELECT lsn || ' ' || pg_walfile_name(lsn) FROM marker
")"
pg_switch

# This test-only journal stays outside both the backup and the restored PGDATA.
# Its generation comes from the confirmed revocation, after the restore point.
sql -c 'BEGIN;
    SELECT singleton FROM rpo_write_authority WHERE singleton FOR UPDATE;
    UPDATE rpo_write_authority SET generation = generation + 1, revoked_at = clock_timestamp() WHERE singleton;
    COMMIT;' >/dev/null
generation >"$journal/revoked-generation"
read -r revocation_segment revoked_at <<<"$(sql -c "
    SELECT pg_walfile_name(pg_current_wal_insert_lsn()) || ' ' ||
    floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
")"
test "$revocation_segment" != "$restore_segment"
pg_switch
for _ in $(seq 1 45); do
    if [ -s "$archive/$restore_segment" ] && [ -s "$archive/$revocation_segment" ]; then break; fi
    sleep 1
done
test -s "$archive/$restore_segment"
test -s "$archive/$revocation_segment"
marker_dump=$(pg_waldump -p "$archive" --rmgr=XLOG "$restore_segment")
grep -qF 'RESTORE_POINT authority_before_revocation' <<<"$marker_dump"
wal_hash=$(sha256sum "$archive/$restore_segment" | cut -d' ' -f1)
stop "$source_data"

cp -R "$work/base" "$restored_data"
chmod 700 "$restored_data"
touch "$restored_data/recovery.signal"
cat >>"$restored_data/postgresql.auto.conf" <<EOF
restore_command = 'cp $archive/%f %p'
recovery_target_name = 'authority_before_revocation'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
archive_mode = off
EOF
start "$restored_data" "$restored_log"
ready=false
for _ in $(seq 1 45); do
    if [ "$(sql -c 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" = f ]; then
        ready=true
        break
    fi
    sleep 1
done
if [ "$ready" != true ]; then
    tail -40 "$restored_log" >&2
    exit 1
fi
grep -qF 'recovery stopping at restore point "authority_before_revocation"' "$restored_log"
restored_id=$(system_id)
restored_timeline=$(timeline)
restored_generation=$(generation)
restored_at=$(server_time)
journal_generation=$(cat "$journal/revoked-generation")
test "$original_id" = "$restored_id"
test "$original_timeline" != "$restored_timeline"
test "$original_generation" = "$restored_generation"
test "$journal_generation" -eq "$((restored_generation + 1))"

printf 'AUTHORITY_PITR %s %s %s %s %s %s %s %s %s %s %s %s\n' \
    "$(uname -m)" "$restored_id" "$original_timeline" "$restored_timeline" \
    "$original_generation" "$restored_generation" "$journal_generation" \
    "$restore_lsn" "$recoverable_at" "$revoked_at" "$restored_at" "$manifest_hash/$wal_hash"
