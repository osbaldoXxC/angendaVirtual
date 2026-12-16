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
        -o "-c listen_addresses='' -k $work -p $PGPORT -c fsync=on -c wal_sync_method=fdatasync -c synchronous_commit=local" \
        -t 60 -w start >/dev/null
}

waiter_snapshot() {
    sql -v row="$1" <<'SQL'
SELECT floor(extract(epoch FROM clock_timestamp() - xact_start) * 1000)::bigint || ' ' ||
       pid || ' ' ||
       (pg_current_wal_flush_lsn() < pg_current_wal_insert_lsn())::text || ' ' ||
       (SELECT count(*) FROM rpo_local_wal_probe WHERE id = :'row'::integer)
FROM pg_stat_activity
WHERE datname = current_database() AND application_name = 'rpo_wal_flush_writer'
  AND query = 'COMMIT;' AND wait_event_type = 'IO' AND wait_event = 'WalSync';
SQL
}

write_probe() {
    PGAPPNAME=rpo_wal_flush_writer sql -v marker="$work/hold.pid" -v row="$1" <<'SQL'
BEGIN;
SET LOCAL transaction_timeout = '2s';
INSERT INTO rpo_local_wal_probe VALUES (:'row'::integer);
SELECT 'PROBE_XID ' || pg_current_xact_id();
COPY (SELECT pg_backend_pid()) TO :'marker';
COMMIT;
SQL
}

wait_for_stalled_writer() {
    local row="$1" writer="$2" snapshot
    for _ in $(seq 1 160); do
        snapshot=$(waiter_snapshot "$row")
        if [[ "$snapshot" =~ ^([0-9]+)\ ([0-9]+)\ true\ 0$ ]] && (( BASH_REMATCH[1] > 2000 )); then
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
    xid=$(awk '$1 == "PROBE_XID" { print $2 }' "$output")
    [[ "$xid" =~ ^[0-9]+$ ]]
    records=$(pg_waldump --path="$data/pg_wal" --start="$first_lsn" --end="$last_lsn" \
        --rmgr=Transaction --xid="$xid")
    grep -qF 'desc: COMMIT' <<<"$records"
}

test -r /wal-flush-delay.so
initdb -D "$data" --no-locale --auth=trust >/dev/null
start
test "$(sql -c 'SHOW fsync')" = on
test "$(sql -c 'SHOW wal_sync_method')" = fdatasync
test "$(sql -c 'SHOW synchronous_commit')" = local
test "$(sql -c 'SELECT count(*) FROM pg_stat_replication')" = 0
sql -c 'CREATE TABLE rpo_local_wal_probe (id integer PRIMARY KEY)' >/dev/null

# Establish that the configured timeout aborts a transaction before it reaches COMMIT.
if sql >"$work/control.out" 2>"$work/control.err" <<'SQL'
BEGIN;
SET LOCAL transaction_timeout = '300ms';
INSERT INTO rpo_local_wal_probe VALUES (1);
SELECT pg_sleep(1);
COMMIT;
SQL
then
    printf 'The transaction timeout did not reject the control\n' >&2
    exit 1
fi
grep -qF 'terminating connection due to transaction timeout' "$work/control.err"
test "$(sql -c 'SELECT count(*) FROM rpo_local_wal_probe')" = 0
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
[[ "$snapshot" =~ ^[0-9]+\ "$backend"\ true\ 0$ ]]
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
