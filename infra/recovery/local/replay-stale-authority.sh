#!/usr/bin/env bash
set -euo pipefail

export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/authority.XXXXXX)
export PGHOST="$work" PGPORT=55432 PGDATABASE=postgres PGUSER=postgres

data="$work/data"
log="$work/postgres.log"
backup=/evidence/base
archive=/evidence/wal
mode=$1

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ]; then
        tail -30 "$log" >&2 || true
    fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m fast -w stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    pg_ctl -D "$data" -l "$log" -o "-c listen_addresses='' -k $work -p $PGPORT" -t 40 -w start >/dev/null
}
generation() { sql -c 'SELECT generation FROM rpo_write_authority WHERE singleton'; }
system_id() { sql -c 'SELECT system_identifier FROM pg_control_system()'; }
server_time() { sql -c 'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint'; }
timeline() { sql -c 'SELECT LEFT(pg_walfile_name(pg_current_wal_insert_lsn()), 8)'; }
pg_switch() { sql -c 'SELECT pg_switch_wal()' >/dev/null; }

session_count() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v session="$1" <<'SQL'
SELECT count(*) FROM auth_sessions
WHERE id = :'session'::uuid AND user_id = :'owner'::uuid
  AND revoked_at IS NULL AND access_expires_at > clock_timestamp()
  AND expires_at > clock_timestamp();
SQL
}

create_source() {
    initdb -D "$data" --no-locale --auth=trust >/dev/null
    cat >>"$data/postgresql.auto.conf" <<EOF
archive_mode = on
archive_command = 'cp %p $archive/%f'
EOF
    start
    createdb agenda_test
    export PGDATABASE=agenda_test
    sql -f /users.sql -f /sessions.sql -f /authority.sql >/dev/null
    sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" \
        -v control="$RPO_FIXTURE_CONTROL" <<'SQL' >/dev/null
INSERT INTO users(id) VALUES (:'owner'::uuid);
INSERT INTO auth_sessions (
    id, user_id, refresh_family_id, access_token_digest, access_issued_at,
    access_expires_at, created_at, expires_at
)
SELECT session_id, :'owner'::uuid, session_id,
       repeat(fixture_digit, 64), current_timestamp, current_timestamp + interval '10 minutes',
       current_timestamp, current_timestamp + interval '1 day'
FROM (VALUES (:'target'::uuid, 'a'), (:'control'::uuid, 'b')) AS test(session_id, fixture_digit);
SQL

    pg_basebackup -D "$backup" -X stream --checkpoint=fast --no-password
    pg_verifybackup "$backup" >/dev/null
    pg_switch
    local original_id original_timeline original_generation recoverable_at
    local restore_lsn restore_segment revoked_generation revoked_at revocation_segment
    local marker_dump manifest_hash wal_hash
    original_id=$(system_id)
    original_timeline=$(timeline)
    original_generation=$(generation)
    recoverable_at=$(server_time)
    read -r restore_lsn restore_segment <<<"$(sql -c "
        WITH marker AS MATERIALIZED (SELECT pg_create_restore_point('authority_before_revocation') AS lsn)
        SELECT lsn || ' ' || pg_walfile_name(lsn) FROM marker
    ")"
    pg_switch

    read -r revoked_generation revoked_at <<<"$(
        sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" <<'SQL'
WITH revoked_session AS (
    UPDATE auth_sessions SET revoked_at = clock_timestamp()
    WHERE id = :'target'::uuid AND user_id = :'owner'::uuid AND revoked_at IS NULL
    RETURNING revoked_at
), revoked_authority AS (
    UPDATE rpo_write_authority SET generation = generation + 1, revoked_at = clock_timestamp()
    WHERE singleton AND EXISTS (SELECT 1 FROM revoked_session)
    RETURNING generation
)
SELECT generation || ' ' || floor(extract(epoch FROM revoked_session.revoked_at) * 1000)::bigint
FROM revoked_session CROSS JOIN revoked_authority;
SQL
    )"
    test "$revoked_generation" -eq "$((original_generation + 1))"
    test "$(session_count "$RPO_FIXTURE_TARGET")" = 0
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    revocation_segment=$(sql -c 'SELECT pg_walfile_name(pg_current_wal_insert_lsn())')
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
    manifest_hash=$(sha256sum "$backup/backup_manifest" | cut -d' ' -f1)
    wal_hash=$(sha256sum "$archive/$restore_segment" | cut -d' ' -f1)

    printf 'AUTHORITY_SOURCE %s %s %s %s %s %s %s %s %s %s\n' \
        "$(uname -m)" "$original_id" "$original_timeline" "$original_generation" \
        "$restore_lsn" "$restore_segment" "$recoverable_at" "$revoked_generation" \
        "$revoked_at" "$manifest_hash/$wal_hash"
}

reconcile_session() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" \
        -v revokedAt="$RPO_FIXTURE_REVOKED_AT" <<'SQL'
WITH reconciled AS (
    UPDATE auth_sessions SET revoked_at = to_timestamp(:'revokedAt'::numeric / 1000)
    WHERE id = :'target'::uuid AND user_id = :'owner'::uuid AND revoked_at IS NULL
    RETURNING id
)
SELECT count(*) FROM reconciled;
SQL
}

recover_database() {
    test ! -w /evidence
    test ! -w "$archive/$RPO_FIXTURE_RESTORE_SEGMENT"
    pg_verifybackup "$backup" >/dev/null
    test "$(sha256sum "$backup/backup_manifest" | cut -d' ' -f1)" = "$RPO_FIXTURE_MANIFEST_HASH"
    test "$(sha256sum "$archive/$RPO_FIXTURE_RESTORE_SEGMENT" | cut -d' ' -f1)" = "$RPO_FIXTURE_WAL_HASH"
    cp -R "$backup" "$data"
    chmod 700 "$data"
    chmod -R u+rwX "$data"
    touch "$data/recovery.signal"
    cat >>"$data/postgresql.auto.conf" <<EOF
restore_command = 'cp $archive/%f %p'
recovery_target_name = 'authority_before_revocation'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
archive_mode = off
EOF
    start
    export PGDATABASE=agenda_test
    local ready=false
    for _ in $(seq 1 45); do
        if [ "$(sql -c 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" = f ]; then
            ready=true
            break
        fi
        sleep 1
    done
    test "$ready" = true
    grep -qF 'recovery stopping at restore point "authority_before_revocation"' "$log"

    local restored_id restored_timeline restored_generation restored_at
    restored_id=$(system_id)
    restored_timeline=$(timeline)
    restored_generation=$(generation)
    restored_at=$(server_time)
    test "$restored_id" = "$RPO_FIXTURE_SYSTEM_ID"
    test "$restored_timeline" != "$RPO_FIXTURE_SOURCE_TIMELINE"
    test "$RPO_FIXTURE_REVOKED_GENERATION" -eq "$((restored_generation + 1))"

    test "$(session_count "$RPO_FIXTURE_TARGET")" = 1
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    test "$(reconcile_session)" = 1
    test "$(reconcile_session)" = 0
    test "$(session_count "$RPO_FIXTURE_TARGET")" = 0
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    test "$(generation)" = "$restored_generation"

    printf 'AUTHORITY_PITR %s %s %s %s %s\n' \
        "$(uname -m)" "$restored_id" "$restored_timeline" "$restored_generation" "$restored_at"
    printf 'AUTHORITY_SESSION_RECONCILED target=revoked unchanged=active replay=0\n'
}

case "$mode" in
    source) create_source ;;
    recover) recover_database ;;
    *) exit 2 ;;
esac
