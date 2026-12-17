#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/wal-flush.XXXXXX)
data="$work/data"
log="$work/postgres.log"
export PGHOST="$work" PGDATABASE=postgres PGUSER=postgres PGPORT=55434

cleanup() {
    local status=$?
    touch "$work/release"
    if [ "$status" -ne 0 ]; then
        for file in "$work/"*.out "$work/"*.err "$log"; do
            if [ -f "$file" ]; then tail -20 "$file" >&2; fi
        done
    fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    AGENDA_RPO_WAL_PROBE_DIR="$work" LD_PRELOAD=/wal-flush-delay.so \
        pg_ctl -D "$data" -l "$log" \
        -o "-c listen_addresses='' -k $work -p $PGPORT -c fsync=on -c wal_sync_method=fdatasync -c synchronous_commit=local -c max_prepared_transactions=4" \
        -t 60 -w start >/dev/null
}

waiter_snapshot() {
    sql -v row="$1" <<'SQL'
SELECT floor(extract(epoch FROM clock_timestamp() - xact_start) * 1000)::bigint || ' ' ||
       pid || ' ' ||
       (pg_current_wal_flush_lsn() < pg_current_wal_insert_lsn())::text || ' ' ||
       (SELECT count(*) FROM rpo_local_wal_probe WHERE id = :'row'::integer) || ' ' ||
       (SELECT count(*) FROM rpo_local_wal_receipts WHERE request_id = :'row'::integer) || ' ' ||
       (SELECT count(*) FROM rpo_local_wal_outbox WHERE request_id = :'row'::integer)
FROM pg_stat_activity
WHERE datname = current_database() AND application_name = 'rpo_wal_flush_writer'
  AND (query = 'COMMIT;' OR query LIKE 'COMMIT PREPARED %')
  AND wait_event_type = 'IO' AND wait_event = 'WalSync';
SQL
}

write_probe_rows() {
    cat <<'SQL'
INSERT INTO rpo_local_wal_probe VALUES (:'row'::integer);
INSERT INTO rpo_local_wal_receipts VALUES (:'row'::integer, pg_current_xact_id(), 'synthetic-payload');
INSERT INTO rpo_local_wal_outbox VALUES (:'row'::integer);
SELECT 'PROBE_XID ' || pg_current_xact_id();
SQL
}

write_probe() {
    {
        cat <<'SQL'
BEGIN;
SET LOCAL transaction_timeout = '2s';
SQL
        write_probe_rows
        cat <<'SQL'
COPY (SELECT pg_backend_pid()) TO :'marker';
COMMIT;
SQL
    } | PGAPPNAME=rpo_wal_flush_writer sql -v marker="$work/hold.pid" -v row="$1"
}

probe_xid() {
    local xid
    xid=$(awk '$1 == "PROBE_XID" { print $2 }' "$1")
    [[ "$xid" =~ ^[0-9]+$ ]]
    printf '%s\n' "$xid"
}

reconcile_probe() {
    sql -v row="$1" -v xid="$2" -v payload="$3" -v systemId="$system_id" -v timeline="$timeline" <<'SQL'
WITH scope AS MATERIALIZED (
    SELECT system_identifier = :'systemId'::bigint
       AND left(pg_walfile_name(pg_current_wal_insert_lsn()), 8) = :'timeline' AS matches
    FROM pg_control_system()
), tx AS (
    SELECT pg_xact_status(:'xid'::xid8) AS status FROM scope WHERE matches
), state AS (
    SELECT EXISTS (SELECT 1 FROM rpo_local_wal_probe WHERE id = :'row'::integer) AS present,
           EXISTS (SELECT 1 FROM rpo_local_wal_outbox WHERE request_id = :'row'::integer) AS queued,
           (SELECT request_xid FROM rpo_local_wal_receipts WHERE request_id = :'row'::integer) AS receipt_xid,
           (SELECT payload FROM rpo_local_wal_receipts WHERE request_id = :'row'::integer) AS payload
)
SELECT CASE
  WHEN status = 'committed' AND receipt_xid = :'xid'::xid8 AND present AND queued
    THEN CASE WHEN payload = :'payload' THEN 'confirmed' ELSE 'conflict' END
  WHEN status = 'aborted' AND receipt_xid IS NULL AND NOT present AND NOT queued THEN 'rolled-back'
  ELSE 'unresolved'
END
FROM state LEFT JOIN tx ON TRUE;
SQL
}

wait_for_stalled_writer() {
    local row="$1" writer="$2" snapshot
    for _ in $(seq 1 160); do
        snapshot=$(waiter_snapshot "$row")
        if [[ "$snapshot" =~ ^([0-9]+)\ ([0-9]+)\ true\ 0\ 0\ 0$ ]] && (( BASH_REMATCH[1] > 2000 )); then
            printf '%s %s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
            return
        fi
        if ! kill -0 "$writer" 2>/dev/null; then break; fi
        sleep 0.1
    done
    return 1
}

assert_wal_commit_record() {
    local first_lsn="$1" last_lsn="$2" output="$3" xid records
    xid=$(probe_xid "$output")
    records=$(pg_waldump --path="$data/pg_wal" --start="$first_lsn" --end="$last_lsn" \
        --rmgr=Transaction --xid="$xid")
    grep -qF 'desc: COMMIT ' <<<"$records"
}

prepare_probe() {
    {
        cat <<'SQL'
BEGIN;
SELECT singleton FROM rpo_prepared_authority WHERE singleton = TRUE FOR SHARE;
SQL
        write_probe_rows
        printf '%s\n' "PREPARE TRANSACTION :'gid';"
    } | sql -v row="$1" -v gid="$2"
}

assert_revocation_waits() {
    if sql -c 'SELECT singleton FROM rpo_prepared_authority WHERE singleton = TRUE FOR UPDATE NOWAIT' \
        >"$work/prepared-lock.out" 2>"$work/prepared-lock.err"
    then
        printf 'Prepared writer released the authority lock early\n' >&2
        return 1
    fi
    grep -qF 'could not obtain lock on row' "$work/prepared-lock.err"
}

test -r /wal-flush-delay.so
initdb -D "$data" --no-locale --auth=trust >/dev/null
start
test "$(sql -c 'SHOW fsync')" = on
test "$(sql -c 'SHOW wal_sync_method')" = fdatasync
test "$(sql -c 'SHOW synchronous_commit')" = local
test "$(sql -c 'SELECT count(*) FROM pg_stat_replication')" = 0
sql <<'SQL' >/dev/null
CREATE TABLE rpo_local_wal_probe (id integer PRIMARY KEY);
CREATE TABLE rpo_local_wal_receipts (
    request_id integer PRIMARY KEY REFERENCES rpo_local_wal_probe,
    request_xid xid8 NOT NULL,
    payload text NOT NULL
);
CREATE TABLE rpo_local_wal_outbox (
    request_id integer PRIMARY KEY REFERENCES rpo_local_wal_receipts
);
SQL
system_id=$(sql -c 'SELECT system_identifier FROM pg_control_system()')
timeline=$(sql -c 'SELECT left(pg_walfile_name(pg_current_wal_insert_lsn()), 8)')
[[ "$system_id" =~ ^[0-9]{1,20}$ && "$timeline" =~ ^[0-9A-F]{8}$ ]]

# Establish that the configured timeout aborts a transaction before it reaches COMMIT.
if {
    cat <<'SQL'
BEGIN;
SET LOCAL transaction_timeout = '2s';
SQL
    write_probe_rows
    cat <<'SQL'
SELECT pg_sleep(4);
COMMIT;
SQL
} | sql -v row=1 >"$work/control.out" 2>"$work/control.err"
then
    printf 'The transaction timeout did not reject the control\n' >&2
    exit 1
fi
grep -qF 'terminating connection due to transaction timeout' "$work/control.err"
test "$(sql -c 'SELECT count(*) FROM rpo_local_wal_probe')" = 0
control_xid=$(probe_xid "$work/control.out")
test "$(reconcile_probe 1 "$control_xid" synthetic-payload)" = rolled-back
printf 'RPO_WAL_FLUSH_CONTROL arch=%s rolled_back=1\n' "$(uname -m)"

start_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
write_probe 2 >"$work/writer.out" 2>"$work/writer.err" &
writer=$!

read -r age_ms _ <<<"$(wait_for_stalled_writer 2 "$writer")"
[[ "$age_ms" =~ ^[0-9]+$ ]]
printf 'RPO_WAL_FLUSH_STALLED arch=%s age_ms=%s flush_pending=1 visible_rows=0\n' "$(uname -m)" "$age_ms"

touch "$work/release"
wait "$writer"
grep -qxF COMMIT "$work/writer.out"
test -f "$work/sync-started"
flush_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
assert_wal_commit_record "$start_lsn" "$flush_lsn" "$work/writer.out"

pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
start
test "$(sql -c 'SELECT array_agg(id ORDER BY id) FROM rpo_local_wal_probe')" = '{2}'
printf 'RPO_WAL_FLUSH_RESTART arch=%s local_rows=2 flush_lsn=%s\n' "$(uname -m)" "$flush_lsn"

# The next writer loses its connection before the test releases fdatasync.
rm -- "$work/release" "$work/hold.pid" "$work/sync-started"
start_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
write_probe 3 >"$work/disconnected.out" 2>"$work/disconnected.err" &
writer=$!
read -r age_ms backend <<<"$(wait_for_stalled_writer 3 "$writer")"
[[ "$age_ms" =~ ^[0-9]+$ && "$backend" =~ ^[0-9]+$ ]]
test "$backend" -gt 1
test "$(cat "$work/hold.pid")" = "$backend"
insert_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
assert_wal_commit_record "$start_lsn" "$insert_lsn" "$work/disconnected.out"
snapshot=$(waiter_snapshot 3)
[[ "$snapshot" =~ ^[0-9]+\ "$backend"\ true\ 0\ 0\ 0$ ]]
ambiguous_xid=$(probe_xid "$work/disconnected.out")
test "$(reconcile_probe 3 "$ambiguous_xid" synthetic-payload)" = unresolved
test ! -e "$work/release"
kill -KILL "$backend"
if wait "$writer"; then
    printf 'The disconnected writer unexpectedly completed\n' >&2
    exit 1
fi
if grep -qxF COMMIT "$work/disconnected.out"; then
    printf 'The client received COMMIT before it disconnected\n' >&2
    exit 1
fi

recovered=
for _ in $(seq 1 120); do
    recovered=$(sql -c 'SELECT array_agg(id ORDER BY id) FROM rpo_local_wal_probe' 2>/dev/null || true)
    if [ "$recovered" = '{2,3}' ]; then break; fi
    sleep 0.2
done
grep -qF "(PID $backend) was terminated by signal 9:" "$log"
test ! -e "$work/sync-started"
test "$recovered" = '{2,3}'
printf 'RPO_WAL_FLUSH_DISCONNECTED arch=%s age_ms=%s sync_started=0 client_commit=0 recovered_row=3\n' "$(uname -m)" "$age_ms"

test "$(reconcile_probe 3 "$ambiguous_xid" synthetic-payload)" = confirmed
test "$(reconcile_probe 3 "$ambiguous_xid" synthetic-payload)" = confirmed
test "$(reconcile_probe 3 "$ambiguous_xid" different-payload)" = conflict
test "$(reconcile_probe 4 "$ambiguous_xid" synthetic-payload)" = unresolved
test "$(reconcile_probe 1 "$control_xid" synthetic-payload)" = rolled-back
test "$(timeline=00000002 reconcile_probe 3 "$ambiguous_xid" synthetic-payload)" = unresolved
test "$(sql -c 'SELECT count(*) FROM rpo_local_wal_outbox WHERE request_id = 3')" = 1
printf 'RPO_WAL_OUTCOME_RECONCILED arch=%s interrupted=confirmed aborted=rolled-back payload=conflict missing=unresolved timeline=unresolved outbox=1\n' "$(uname -m)"

sql <<'SQL' >/dev/null
CREATE TABLE rpo_prepared_authority (singleton boolean PRIMARY KEY CHECK (singleton));
INSERT INTO rpo_prepared_authority VALUES (TRUE);
SQL
prepare_probe 4 rpo-expiring >"$work/prepared-expiring.out"
rollback_xid=$(probe_xid "$work/prepared-expiring.out")
test "$(sql -c "SELECT gid FROM pg_prepared_xacts WHERE gid = 'rpo-expiring'")" = rpo-expiring
test "$(reconcile_probe 4 "$rollback_xid" synthetic-payload)" = unresolved
assert_revocation_waits
sql -c "SELECT pg_sleep_until(prepared + interval '1 second') FROM pg_prepared_xacts WHERE gid = 'rpo-expiring'" >/dev/null
test "$(sql -c "SELECT clock_timestamp() >= prepared + interval '1 second' FROM pg_prepared_xacts WHERE gid = 'rpo-expiring'")" = t
sql -c "ROLLBACK PREPARED 'rpo-expiring'" >/dev/null
test "$(reconcile_probe 4 "$rollback_xid" synthetic-payload)" = rolled-back
test "$(sql -c 'SELECT singleton FROM rpo_prepared_authority WHERE singleton = TRUE FOR UPDATE NOWAIT')" = t
printf 'RPO_PREPARED_EXPIRED arch=%s rolled_back=1 visible_rows=0 authority_released=1\n' "$(uname -m)"

prepare_probe 5 rpo-in-flight >"$work/prepared-in-flight.out"
prepared_xid=$(probe_xid "$work/prepared-in-flight.out")
start_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
rm -f -- "$work/hold.pid" "$work/sync-started"
PGAPPNAME=rpo_wal_flush_writer sql -v marker="$work/hold.pid" \
    >"$work/prepared-commit.out" 2>"$work/prepared-commit.err" <<'SQL' &
SET statement_timeout = '2s';
COPY (SELECT pg_backend_pid()) TO :'marker';
COMMIT PREPARED 'rpo-in-flight';
SQL
writer=$!
read -r age_ms backend <<<"$(wait_for_stalled_writer 5 "$writer")"
[[ "$age_ms" =~ ^[0-9]+$ && "$backend" =~ ^[0-9]+$ ]]
test "$(cat "$work/hold.pid")" = "$backend"
test "$(reconcile_probe 5 "$prepared_xid" synthetic-payload)" = unresolved
test ! -e "$work/sync-started"
assert_revocation_waits
touch "$work/release"
if wait "$writer"; then
    grep -qxF 'COMMIT PREPARED' "$work/prepared-commit.out"
    client_result=confirmed
else
    grep -qF 'statement timeout' "$work/prepared-commit.err"
    client_result=timeout
fi
test -f "$work/sync-started"
flush_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
prepared_records=$(pg_waldump --path="$data/pg_wal" --start="$start_lsn" --end="$flush_lsn" --rmgr=Transaction)
if ! grep -qF "desc: COMMIT_PREPARED $prepared_xid:" <<<"$prepared_records"; then
    printf 'Missing prepared commit for XID %s\n%s\n' "$prepared_xid" "$prepared_records" >&2
    exit 1
fi
test "$(sql -c 'SELECT count(*) FROM pg_prepared_xacts')" = 0
test "$(sql -c 'SELECT singleton FROM rpo_prepared_authority WHERE singleton = TRUE FOR UPDATE NOWAIT')" = t
pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
start
test "$(reconcile_probe 5 "$prepared_xid" synthetic-payload)" = confirmed
printf 'RPO_PREPARED_LATE_COMMIT arch=%s age_ms=%s client=%s recovered_row=5 flush_lsn=%s\n' \
    "$(uname -m)" "$age_ms" "$client_result" "$flush_lsn"
