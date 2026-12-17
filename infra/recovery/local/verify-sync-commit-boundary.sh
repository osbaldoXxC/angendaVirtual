#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/commit-boundary.XXXXXX)
data="$work/data"
log="$work/postgres.log"
export PGHOST="$work" PGDATABASE=postgres PGUSER=postgres PGPORT=55433

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ]; then
        for file in "$work/"*.err "$log"; do
            if [ -f "$file" ]; then tail -12 "$file" >&2; fi
        done
    fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    pg_ctl -D "$data" -l "$log" \
        -o "-c listen_addresses='' -k $work -p $PGPORT -c fsync=on -c synchronous_commit=local -c synchronous_standby_names=rpo_probe_missing_standby" \
        -t 40 -w start >/dev/null
}
find_sync_waiter() {
    local pid
    for _ in $(seq 1 80); do
        pid=$(sql -v app="$1" <<'SQL'
SELECT pid FROM pg_stat_activity
WHERE datname = current_database() AND application_name = :'app' AND wait_event = 'SyncRep';
SQL
        )
        if [[ "$pid" =~ ^[0-9]+$ ]]; then
            printf '%s\n' "$pid"
            return
        fi
        if ! kill -0 "$2" 2>/dev/null; then break; fi
        sleep 0.1
    done
    return 1
}

wait_past_timeout() {
    local age_ms
    age_ms=$(sql -v pid="$1" -v limitMs="$2" -v mode="$3" <<'SQL'
SELECT pg_sleep(GREATEST(0.02, :'limitMs'::numeric / 1000 + 0.1 -
       extract(epoch FROM clock_timestamp() -
           CASE WHEN :'mode' = 'transaction' THEN xact_start ELSE query_start END)))
FROM pg_stat_activity WHERE pid = :'pid'::int AND wait_event = 'SyncRep';
SELECT floor(extract(epoch FROM clock_timestamp() -
       CASE WHEN :'mode' = 'transaction' THEN xact_start ELSE query_start END) * 1000)::bigint
FROM pg_stat_activity WHERE pid = :'pid'::int AND wait_event = 'SyncRep';
SQL
    )
    age_ms=$(printf '%s\n' "$age_ms" | sed '/^$/d')
    if ! [[ "$age_ms" =~ ^[0-9]+$ ]] || ! test "$age_ms" -gt "$2"; then
        return 1
    fi
    printf '%s\n' "$age_ms"
}

cancel_sync_wait() {
    test "$(sql -v pid="$1" -v app="$2" <<'SQL'
SELECT pg_cancel_backend(pid) FROM pg_stat_activity
WHERE pid = :'pid'::int AND datname = current_database()
  AND wait_event = 'SyncRep' AND application_name = :'app';
SQL
)" = t
}

initdb -D "$data" --no-locale --auth=trust >/dev/null
start
test "$(sql -c 'SHOW fsync')" = on
test "$(sql -c 'SELECT count(*) FROM pg_stat_replication')" = 0
sql -c 'CREATE TABLE rpo_commit_probe (id integer PRIMARY KEY)' >/dev/null

# Positive control. The same database terminates a long transaction before COMMIT.
if sql >"$work/control.out" 2>"$work/control.err" <<'SQL'
BEGIN;
SET LOCAL transaction_timeout = '250ms';
INSERT INTO rpo_commit_probe VALUES (1);
SELECT pg_sleep(1);
COMMIT;
SQL
then
    printf 'The transaction timeout did not reject the control\n' >&2
    exit 1
fi
grep -qF 'terminating connection due to transaction timeout' "$work/control.err"
test "$(sql -c 'SELECT count(*) FROM rpo_commit_probe WHERE id = 1')" = 0
printf 'RPO_TRANSACTION_TIMEOUT_ROLLBACK arch=%s\n' "$(uname -m)"

begin_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
PGAPPNAME=rpo_commit_probe_writer sql >"$work/writer.out" 2>"$work/writer.err" <<'SQL' &
BEGIN;
SET LOCAL transaction_timeout = '2s';
SET LOCAL statement_timeout = '0';
SET LOCAL synchronous_commit = 'remote_apply';
INSERT INTO rpo_commit_probe VALUES (2);
SELECT 'PROBE_XID ' || pg_current_xact_id();
COMMIT;
SQL
writer=$!
waiter=$(find_sync_waiter rpo_commit_probe_writer "$writer")
age_ms=$(wait_past_timeout "$waiter" 2000 transaction)
xid=$(awk '$1 == "PROBE_XID" { print $2 }' "$work/writer.out")
[[ "$xid" =~ ^[0-9]+$ ]]
flush_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
wal=$(pg_waldump --path="$data/pg_wal" --start="$begin_lsn" --end="$flush_lsn" \
    --rmgr=Transaction --xid="$xid")
grep -qF 'desc: COMMIT' <<<"$wal"
printf 'RPO_SYNC_WAIT_LOCAL_WAL arch=%s age_ms=%s flush_lsn=%s\n' "$(uname -m)" "$age_ms" "$flush_lsn"

cancel_sync_wait "$waiter" rpo_commit_probe_writer
wait "$writer"
grep -qxF COMMIT "$work/writer.out"
grep -qF 'has already committed locally' "$work/writer.err"
test "$(sql -c 'SELECT count(*) FROM rpo_commit_probe WHERE id = 2')" = 1

# Observe a synchronous COMMIT after its configured statement timeout as well.
PGAPPNAME=rpo_commit_probe_statement sql >"$work/statement.out" 2>"$work/statement.err" <<'SQL' &
BEGIN;
SET LOCAL statement_timeout = '1s';
SET LOCAL synchronous_commit = 'remote_apply';
INSERT INTO rpo_commit_probe VALUES (3);
COMMIT;
SQL
statement=$!
waiter=$(find_sync_waiter rpo_commit_probe_statement "$statement")
age_ms=$(wait_past_timeout "$waiter" 1000 statement)
printf 'RPO_SYNC_STATEMENT_WAIT arch=%s age_ms=%s\n' "$(uname -m)" "$age_ms"
cancel_sync_wait "$waiter" rpo_commit_probe_statement
wait "$statement"
grep -qxF COMMIT "$work/statement.out"
grep -qF 'has already committed locally' "$work/statement.err"

# Stop the disposable server without a checkpoint and restart on the same volume.
pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
start
test "$(sql -c 'SELECT array_agg(id ORDER BY id) FROM rpo_commit_probe')" = '{2,3}'
test "$(sql -c 'SELECT count(*) FROM pg_stat_replication')" = 0
printf 'RPO_SYNC_CANCEL_RESTART arch=%s local_rows=2,3 standby_ack=0\n' "$(uname -m)"
