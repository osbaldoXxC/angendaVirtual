#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/prepared-recovery.XXXXXX)
data="$work/data"
log="$work/postgres.log"
backup=/vault/base
archive=/vault/wal
export PGHOST="$work" PGDATABASE=postgres PGUSER=postgres PGPORT=55435

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ] && [ -f "$log" ]; then tail -35 "$log" >&2; fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    pg_ctl -D "$data" -l "$log" \
        -o "-c listen_addresses='' -k $work -p $PGPORT -c max_prepared_transactions=4 -c fsync=on" \
        -w -t 60 start >/dev/null
}

cluster_id() { sql -c 'SELECT system_identifier FROM pg_control_system()'; }
prepared_gids() { sql -c 'SELECT gid FROM pg_prepared_xacts ORDER BY gid'; }
effects() {
    sql -v request="$1" <<'SQL'
SELECT (SELECT count(*) FROM rpo_prepared_fixture WHERE id = :'request'::int) || '|' ||
       (SELECT count(*) FROM rpo_prepared_receipt WHERE request_id = :'request'::int) || '|' ||
       (SELECT count(*) FROM rpo_prepared_outbox WHERE request_id = :'request'::int);
SQL
}

prepare_request() {
    sql -q -v request="$1" -v gid="$2" <<'SQL'
BEGIN;
INSERT INTO rpo_prepared_fixture VALUES (:'request'::integer);
INSERT INTO rpo_prepared_receipt VALUES (:'request'::integer, pg_current_xact_id());
INSERT INTO rpo_prepared_outbox VALUES (:'request'::integer);
SELECT pg_current_xact_id();
PREPARE TRANSACTION :'gid';
SQL
}

check_archived_prepare() {
    local stop_lsn="$1" commit_xid="$2" reject_xid="$3" start_lsn segment
    read -r start_lsn segment < <(
        sed -nE 's@^START WAL LOCATION: ([0-9A-F]+/[0-9A-F]+) \(file ([0-9A-F]{24})\)$@\1 \2@p' \
            "$backup/backup_label"
    )
    pg_waldump --quiet --path="$archive" --start="$start_lsn" --end="$stop_lsn" \
        --timeline="0x${segment:0:8}"
    local records xid
    for xid in "$commit_xid:commit" "$reject_xid:reject"; do
        records=$(pg_waldump --path="$archive" --start="$start_lsn" --end="$stop_lsn" \
            --timeline="0x${segment:0:8}" --rmgr=Transaction --xid="${xid%:*}")
        grep -qF "desc: PREPARE gid rpo-pitr-${xid#*:}:" <<<"$records"
        if grep -q 'desc: \(COMMIT\|ABORT\)' <<<"$records"; then return 1; fi
    done
}

archive_through() {
    local segment
    segment=$(sql -v lsn="$1" <<'SQL'
SELECT pg_walfile_name(:'lsn'::pg_lsn);
SQL
    )
    [[ "$segment" =~ ^[0-9A-F]{24}$ ]]
    sql -c 'SELECT pg_switch_wal()' >/dev/null
    for _ in $(seq 1 60); do
        if [ -f "$archive/$segment" ] && [ -f "$data/pg_wal/archive_status/$segment.done" ]; then
            printf '%s\n' "$segment"
            return
        fi
        sleep 1
    done
    return 1
}

check_archived_source_outcomes() {
    local stop_lsn="$1" source_end_lsn="$2" timeline="$3" commit_xid="$4" reject_xid="$5"
    local records
    records=$(pg_waldump --path="$archive" --start="$stop_lsn" --end="$source_end_lsn" \
        --timeline="0x$timeline" --rmgr=Transaction)
    grep -qF "desc: ABORT_PREPARED $commit_xid:" <<<"$records"
    grep -qF "desc: COMMIT_PREPARED $reject_xid:" <<<"$records"
}

source_backup() {
    mkdir -m 700 "$archive"
    initdb -D "$data" --no-locale --auth=trust --wal-segsize=16 >/dev/null
    cat >>"$data/postgresql.auto.conf" <<EOF
archive_mode = on
archive_command = 'cp %p $archive/%f'
EOF
    start
    sql <<'SQL' >/dev/null
CREATE TABLE rpo_prepared_fixture (id integer PRIMARY KEY);
CREATE TABLE rpo_prepared_receipt (
    request_id integer PRIMARY KEY REFERENCES rpo_prepared_fixture,
    xid xid8 NOT NULL
);
CREATE TABLE rpo_prepared_outbox (request_id integer PRIMARY KEY REFERENCES rpo_prepared_receipt);
SQL
    pg_basebackup -D "$backup" -X stream --checkpoint=fast --no-password
    pg_verifybackup "$backup" >/dev/null

    local commit_xid reject_xid stop_lsn stop_segment source_end_lsn
    commit_xid=$(prepare_request 1 rpo-pitr-commit)
    reject_xid=$(prepare_request 2 rpo-pitr-reject)
    [[ "$commit_xid" =~ ^[0-9]+$ && "$reject_xid" =~ ^[0-9]+$ ]]
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'
    stop_lsn=$(sql -c "SELECT pg_create_restore_point('rpo_after_prepare')")
    stop_segment=$(archive_through "$stop_lsn")
    check_archived_prepare "$stop_lsn" "$commit_xid" "$reject_xid"

    # Give the source outcomes opposite to the adjudications on the restored copy.
    sql -c "ROLLBACK PREPARED 'rpo-pitr-commit'" >/dev/null
    sql -c "COMMIT PREPARED 'rpo-pitr-reject'" >/dev/null
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '1|1|1'
    source_end_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
    archive_through "$source_end_lsn" >/dev/null
    check_archived_source_outcomes "$stop_lsn" "$source_end_lsn" "${stop_segment:0:8}" "$commit_xid" "$reject_xid"
    printf '%s %s %s %s %s %s\n' "$(cluster_id)" "$stop_lsn" "$stop_segment" \
        "$commit_xid" "$reject_xid" "$source_end_lsn" >/vault/prepare-proof
    sync -f /vault
    printf 'RPO_PREPARE_ARCHIVED arch=%s stop_lsn=%s source_outcomes=rollback,commit\n' "$(uname -m)" "$stop_lsn"
}

restore_backup() {
    local origin_id stop_lsn stop_segment commit_xid reject_xid source_end_lsn
    read -r origin_id stop_lsn stop_segment commit_xid reject_xid source_end_lsn </vault/prepare-proof
    [[ "$origin_id" =~ ^[0-9]+$ && "$stop_lsn" =~ ^[0-9A-F]+/[0-9A-F]+$ ]]
    [[ "$source_end_lsn" =~ ^[0-9A-F]+/[0-9A-F]+$ ]]
    [[ "$stop_segment" =~ ^[0-9A-F]{24}$ && "$commit_xid" =~ ^[0-9]+$ && "$reject_xid" =~ ^[0-9]+$ ]]
    pg_verifybackup "$backup" >/dev/null
    check_archived_prepare "$stop_lsn" "$commit_xid" "$reject_xid"
    check_archived_source_outcomes "$stop_lsn" "$source_end_lsn" "${stop_segment:0:8}" "$commit_xid" "$reject_xid"
    cp -R -- "$backup" "$data"
    chmod 700 "$data"
    chmod -R u+rwX "$data"
    cat >>"$data/postgresql.auto.conf" <<EOF
archive_mode = off
restore_command = 'cp $archive/%f %p'
recovery_target_name = 'rpo_after_prepare'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
EOF
    touch "$data/recovery.signal"
    start
    local ready=false
    for _ in $(seq 1 45); do
        if [ "$(sql -c 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" = f ]; then
            ready=true
            break
        fi
        sleep 1
    done
    test "$ready" = true
    test "$(cluster_id)" = "$origin_id"
    grep -qF 'recovery stopping at restore point "rpo_after_prepare"' "$log"
    local timeline
    timeline=$(sql -c 'SELECT left(pg_walfile_name(pg_current_wal_insert_lsn()), 8)')
    test "$timeline" != "${stop_segment:0:8}"
    test "$(prepared_gids)" = $'rpo-pitr-commit\nrpo-pitr-reject'
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'

    pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
    start
    test "$(prepared_gids)" = $'rpo-pitr-commit\nrpo-pitr-reject'
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'
    printf 'RPO_PREPARE_RECOVERED arch=%s stop_lsn=%s timeline=%s prepared=2 visible=0 restart=preserved\n' \
        "$(uname -m)" "$stop_lsn" "$timeline"

    sql -c "COMMIT PREPARED 'rpo-pitr-commit'" >/dev/null
    sql -c "ROLLBACK PREPARED 'rpo-pitr-reject'" >/dev/null
    test -z "$(prepared_gids)"
    test "$(effects 1)" = '1|1|1'
    test "$(effects 2)" = '0|0|0'
    test "$(sql -c 'SELECT xid FROM rpo_prepared_receipt WHERE request_id = 1')" = "$commit_xid"
    test "$(sql -v xid="$reject_xid" <<'SQL'
SELECT pg_xact_status(:'xid'::xid8);
SQL
)" = aborted
    printf 'RPO_PREPARE_ADJUDICATED arch=%s committed=1 rolled_back=1 receipts=1 outbox=1\n' "$(uname -m)"
}

case "$1" in
    source) source_backup ;;
    restore) restore_backup ;;
    *) exit 2 ;;
esac
