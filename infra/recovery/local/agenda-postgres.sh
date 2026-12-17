#!/usr/bin/env bash
set -euo pipefail
export PGDATA=/work/data PGDATABASE=agenda_test PGUSER=postgres PGHOST=/work
sql() { psql -qAtX -v ON_ERROR_STOP=1 "$@"; }
case "$1" in
    source|restore)
        chown postgres:postgres /work
        if [[ "$1" == source ]]; then
            install -d -m 700 -o postgres -g postgres /staging/wal
            printf '%s\n' "$PGPASSWORD" >/work/pw
            chown postgres:postgres /work/pw
            chmod 600 /work/pw
            gosu postgres initdb --no-locale -A scram-sha-256 --pwfile=/work/pw -D "$PGDATA" >/dev/null
            rm /work/pw
            gateway=$(awk '$2 == "00000000" {print $3;exit}' /proc/net/route)
            [[ "$gateway" =~ ^[0-9A-F]{8}$ ]]
            printf 'host agenda_test postgres %d.%d.%d.%d/32 scram-sha-256\n' "0x${gateway:6:2}" "0x${gateway:4:2}" "0x${gateway:2:2}" "0x${gateway:0:2}" >>"$PGDATA/pg_hba.conf"
            options=(-c archive_mode=on -c "archive_command=cp %p /staging/wal/%f.tmp && mv /staging/wal/%f.tmp /staging/wal/%f")
        else
            gosu postgres test ! -w /vault/base/backup_manifest
            (cd /vault; sha256sum --quiet -c chain; pg_verifybackup base)
            cp -a /vault/base "$PGDATA"
            touch "$PGDATA/recovery.signal"
            chown postgres:postgres "$PGDATA/recovery.signal"
            options=(-c archive_mode=off -c "restore_command=cp /vault/wal/%f %p" -c "recovery_target_name=$2" -c recovery_target_action=promote)
        fi
        exec gosu postgres postgres -D "$PGDATA" -k /work -c 'listen_addresses=*' -c max_prepared_transactions=8 "${options[@]}"
        ;;
    migrate)
        createdb agenda_test
        printf '\\i %s\n' /migrations/*/migration.sql | sql >/dev/null
        ;;
    backup)
        gosu postgres pg_basebackup -D /work/base -X stream --checkpoint=fast --no-password
        cp -a /work/base /staging/base
        sync -f /staging
        ;;
    seal)
        read -r lsn segment < <(sql -v marker="$2" <<'SQL'
WITH point AS MATERIALIZED (SELECT pg_create_restore_point(:'marker') AS lsn)
SELECT lsn || ' ' || pg_walfile_name(lsn) FROM point;
SQL
        )
        sql -c 'SELECT pg_switch_wal()' >/dev/null
        for attempt in $(seq 1 120); do
            if test -f "$PGDATA/pg_wal/archive_status/$segment.done"; then echo "$lsn"; exit 0; fi
            sleep .25
        done
        exit 1
        ;;
    *) exit 2 ;;
esac
