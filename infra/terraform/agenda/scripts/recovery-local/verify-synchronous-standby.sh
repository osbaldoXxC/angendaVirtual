#!/usr/bin/env bash
# Only for the disposable, networkless PostgreSQL 18 lab. No host data directories.
set -euo pipefail
export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
test "$(id -un)" = postgres
test "$(stat -f -c %T /work)" = tmpfs
work=$(mktemp -d /work/t029-sync.XXXXXX)
primary="$work/primary"
standby="$work/standby"
export PGHOST="$work" PGUSER=postgres PGDATABASE=postgres PGCONNECT_TIMEOUT=3
p=55329
s=55330
cleanup() {
    local status=$?
    for node in "$primary" "$standby"; do
        if [ "$status" -ne 0 ] && [ -f "$node.log" ]; then tail -12 "$node.log" >&2; fi
        if pg_ctl -D "$node" status >/dev/null 2>&1; then
            pg_ctl -D "$node" -m immediate -t 30 -w stop >/dev/null
        fi
    done
}
trap cleanup EXIT
sql() { psql -X -Atq -v ON_ERROR_STOP=1 -p "$1" -c "$2"; }
await_sql() {
    local port=$1 query=$2 expected=$3
    for _ in $(seq 1 120); do
        if [ "$(sql "$port" "$query" 2>/dev/null)" = "$expected" ]; then return 0; fi
        sleep 0.25
    done
    echo "Timeout waiting for $expected at $port" >&2
    return 1
}
initdb -D "$primary" --no-locale --auth-local=peer --auth-host=reject >/dev/null
cat >> "$primary/postgresql.conf" <<EOF
listen_addresses = ''
unix_socket_directories = '$work'
wal_level = replica
max_wal_senders = 4
wal_keep_size = '64MB'
synchronous_standby_names = 'FIRST 1 (t029_standby)'
synchronous_commit = remote_apply
EOF
pg_ctl -D "$primary" -l "$primary.log" -o "-p $p" -w -t 60 start >/dev/null
pg_basebackup -p "$p" -D "$standby" -X stream --checkpoint=fast --no-password
pg_verifybackup "$standby" >/dev/null
touch "$standby/standby.signal"
cat >> "$standby/postgresql.auto.conf" <<EOF
primary_conninfo = 'host=$work port=$p user=postgres application_name=t029_standby'
synchronous_standby_names = ''
default_transaction_read_only = on
EOF
pg_ctl -D "$standby" -l "$standby.log" -o "-p $s" -w -t 90 start >/dev/null
await_sql "$p" "SELECT state, sync_state FROM pg_stat_replication WHERE application_name='t029_standby'" 'streaming|sync'
test "$(sql "$p" 'SHOW synchronous_commit')" = remote_apply
test "$(sql "$s" 'SELECT pg_is_in_recovery()')" = t
identity=$(sql "$p" 'SELECT system_identifier FROM pg_control_system()')
test -n "$identity"
test "$(sql "$s" 'SELECT system_identifier FROM pg_control_system()')" = "$identity"

sql "$p" 'CREATE TABLE appointments(id int PRIMARY KEY, revision int NOT NULL);
    CREATE TABLE access_fixture(id int PRIMARY KEY, revoked boolean NOT NULL);
    INSERT INTO appointments VALUES (1,1), (2,1);
    INSERT INTO access_fixture VALUES (1,false);'
sql "$s" 'SELECT pg_wal_replay_pause()' >/dev/null
await_sql "$s" 'SELECT pg_get_wal_replay_pause_state()' paused
PGAPPNAME=t029_writer sql "$p" 'BEGIN;
    UPDATE appointments SET revision=2 WHERE id=1;
    DELETE FROM appointments WHERE id=2;
    UPDATE access_fixture SET revoked=true WHERE id=1;
    COMMIT;' >"$work/commit" 2>"$work/commit.err" &
writer=$!
await_sql "$p" "SELECT wait_event FROM pg_stat_activity WHERE application_name='t029_writer'" SyncRep
kill -0 "$writer"
test "$(sql "$s" 'SELECT count(*), max(revision) FROM appointments')" = '2|1'
sql "$s" 'SELECT pg_wal_replay_resume()' >/dev/null
for _ in $(seq 1 120); do
    if ! kill -0 "$writer" 2>/dev/null; then break; fi
    sleep 0.25
done
if kill -0 "$writer" 2>/dev/null; then echo 'Writer still waiting' >&2; exit 1; fi
wait "$writer"
test ! -s "$work/commit.err"
readback='SELECT count(*), min(id), max(revision), (SELECT revoked FROM access_fixture WHERE id=1) FROM appointments'
test "$(sql "$s" "$readback")" = '1|1|2|t'
confirmed=$(sql "$s" 'SELECT pg_last_wal_replay_lsn()')
[[ "$confirmed" =~ ^[0-9A-F]+/[0-9A-F]+$ ]]
echo "T029_SYNC_COMMIT_PASS wait=SyncRep mode=remote_apply applied=$confirmed"

# Physical isolation is emulated here by stopping the only primary in this sandbox.
can_promote() {
    local expected_id=$1 target=$2 status=0
    pg_ctl -D "$primary" status >/dev/null 2>&1 || status=$?
    [ "$status" -eq 3 ] || return 1
    [ "$(sql "$s" 'SELECT system_identifier FROM pg_control_system()')" = "$expected_id" ] || return 1
    [[ "$target" =~ ^[0-9A-F]+/[0-9A-F]+$ ]] || return 1
    [ "$(sql "$s" "SELECT pg_is_in_recovery() AND pg_last_wal_replay_lsn() >= '$target'::pg_lsn")" = t ]
}
if can_promote "$identity" "$confirmed"; then echo 'Live primary ignored' >&2; exit 1; fi
start=$(date +%s%3N)
pg_ctl -D "$primary" -m immediate -t 45 -w stop >/dev/null
if can_promote 0 "$confirmed" || can_promote "$identity" FFFFFFFF/FFFFFFFF; then
    echo 'Invalid standby accepted' >&2; exit 1
fi
can_promote "$identity" "$confirmed"
pg_ctl -D "$standby" -w -t 60 promote >/dev/null
test "$(sql "$s" 'SELECT pg_is_in_recovery()')" = f
test "$(sql "$s" "$readback")" = '1|1|2|t'
test "$(sql "$s" 'SHOW transaction_read_only')" = on
if sql "$s" 'INSERT INTO appointments VALUES(3,1)' 2>"$work/write.err"; then exit 1; fi
grep -q 'read-only transaction' "$work/write.err"
elapsed=$(( $(date +%s%3N) - start ))
echo "T029_FAILOVER_PASS arch=$(uname -m) live_primary=refused wrong_cluster=refused lag=refused revision=2 deleted=absent revoked=true default_read_only=on elapsed_ms=$elapsed"
