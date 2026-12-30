#!/usr/bin/env bash
set -euo pipefail

export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/t029-wal.XXXXXX)
data="$work/data"
archive="$work/archive"
export PGHOST="$work" PGUSER=postgres PGDATABASE=postgres PGPORT=55329

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ] && [ -f "$work/postgres.log" ]; then
        tail -40 "$work/postgres.log" >&2
    fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m fast -w -t 25 stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }

start_fixture() {
    mkdir -m 700 "$archive"
    initdb -D "$data" --no-locale --auth=trust --wal-segsize=16 >/dev/null
    cat >>"$data/postgresql.conf" <<EOF
listen_addresses = ''
archive_mode = on
archive_command = 'cp %p $archive/%f'
archive_timeout = 0
autovacuum = off
EOF
    pg_ctl -D "$data" -l "$work/postgres.log" -o "-k $work -p $PGPORT" -w -t 60 start >/dev/null
    sql <<'SQL' >/dev/null
CREATE TABLE fixture (id integer PRIMARY KEY, revision integer NOT NULL DEFAULT 0);
CREATE TABLE fixture_audit (id integer, revision integer, value text, PRIMARY KEY (id, revision));
CREATE TABLE fixture_outbox (id integer, revision integer, PRIMARY KEY (id, revision));
INSERT INTO fixture (id) SELECT generate_series(1, 10);
CHECKPOINT;
SELECT pg_switch_wal();
SQL
    cat >"$work/fixture.pgbench" <<'SQL'
\set fixture_id :client_id + 1
BEGIN;
UPDATE fixture SET revision = revision + 1 WHERE id = :fixture_id;
INSERT INTO fixture_audit
    SELECT id, revision, md5(id::text || ':' || revision::text) FROM fixture WHERE id = :fixture_id;
INSERT INTO fixture_outbox
    SELECT id, revision FROM fixture WHERE id = :fixture_id;
COMMIT;
SQL
}

await_archived_segment() {
    local segment="$1"
    for _ in $(seq 1 60); do
        if [ -f "$data/pg_wal/archive_status/$segment.done" ]; then
            test -f "$archive/$segment"
            return
        fi
        sleep 1
    done
    printf 'WAL segment not archived: %s\n' "$segment" >&2
    return 1
}

measure_wal() {
    local sample="$1" clients="$2" jobs="$3" transactions="$4"
    local start_lsn end_lsn wal_bytes segment raw_bytes gzip_bytes
    start_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
    pgbench --no-vacuum --client="$clients" --jobs="$jobs" --transactions="$transactions" \
        --file="$work/fixture.pgbench" >"$work/$sample.pgbench.log"
    end_lsn=$(sql -c 'SELECT pg_current_wal_insert_lsn()')
    wal_bytes=$(sql -v start="$start_lsn" -v end="$end_lsn" <<'SQL'
SELECT pg_wal_lsn_diff(:'end'::pg_lsn, :'start'::pg_lsn);
SQL
    )
    segment=$(sql -v start="$start_lsn" -v end="$end_lsn" <<'SQL'
SELECT pg_walfile_name(:'end'::pg_lsn)
WHERE pg_walfile_name(:'start'::pg_lsn + 1::numeric) = pg_walfile_name(:'end'::pg_lsn);
SQL
    )
    [[ "$segment" =~ ^[0-9A-F]{24}$ ]]
    test "$wal_bytes" -gt 0
    test "$wal_bytes" -lt 16777216
    sql -c 'SELECT pg_switch_wal()' >/dev/null
    await_archived_segment "$segment"
    raw_bytes=$(stat -c '%s' "$archive/$segment")
    gzip_bytes=$(gzip -n -6 -c -- "$archive/$segment" | wc -c)
    test "$raw_bytes" -eq 16777216
    test "$gzip_bytes" -gt 0
    printf 'T029_WAL arch=%s sample=%s clients=%s transactions=%s wal_bytes=%s archived_bytes=%s gzip_bytes=%s\n' \
        "$(uname -m)" "$sample" "$clients" "$((clients * transactions))" "$wal_bytes" "$raw_bytes" "$gzip_bytes"
}

measure_base() {
    local tar_bytes gzip_bytes
    pg_basebackup -D "$work/base" -X stream --checkpoint=fast --no-password
    pg_verifybackup "$work/base" >/dev/null
    tar -C "$work/base" -cf "$work/base.tar" .
    tar_bytes=$(stat -c '%s' "$work/base.tar")
    gzip_bytes=$(gzip -n -6 -c -- "$work/base.tar" | wc -c)
    test "$tar_bytes" -gt 0
    test "$gzip_bytes" -gt 0
    printf 'T029_BASE arch=%s verified=1 tar_bytes=%s gzip_bytes=%s\n' "$(uname -m)" "$tar_bytes" "$gzip_bytes"
}

start_fixture
measure_wal one 1 1 1
measure_wal concurrent 10 2 100
test "$(sql -c 'SELECT sum(revision) FROM fixture')" = 1001
test "$(sql -c 'SELECT count(*) FROM fixture_audit')" = 1001
test "$(sql -c 'SELECT count(*) FROM fixture_outbox')" = 1001
measure_base
