#!/bin/bash
set -euo pipefail
export PGDATABASE=agenda_test
export PGUSER=agenda_test
mode="${2:-custody}"
case "$mode" in
    custody|incident) ;;
    *) exit 2 ;;
esac
read -r segment lsn manifest_digest wal_digest < /evidence/receipt
test "$(id -u)" -eq 65534
test "$(id -g)" -eq "$1"
test ! -w /evidence
test ! -w "/evidence/wal/$segment"
test ! -e /var/lib/postgresql/18/docker/PG_VERSION
test "$(sha256sum /evidence/base/backup_manifest | cut -d' ' -f1)" = "$manifest_digest"
test "$(sha256sum "/evidence/wal/$segment" | cut -d' ' -f1)" = "$wal_digest"
pg_verifybackup /evidence/base
pg_waldump -p /evidence/wal --rmgr=XLOG "$segment" | grep -F 'RESTORE_POINT agenda_t029_custody'
work=$(mktemp -d /tmp/t029-readback.XXXXXX)
if [ "$mode" = custody ]; then
    mkdir "$work/no-wal"
    cp -R /evidence/base "$work/replay"
    chmod 700 "$work/replay"
    chmod -R u+rwX "$work/replay"
    touch "$work/replay/recovery.signal"
    cat >> "$work/replay/postgresql.auto.conf" <<EOF
restore_command = 'cp $work/no-wal/%f %p'
recovery_target_name = 'agenda_t029_custody'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
EOF
    pg_ctl -D "$work/replay" -l "$work/incomplete.log" -o "-c listen_addresses='' -k $work -p 55432 -c archive_mode=off -c hot_standby=off" -t 30 -w start || true
    for _ in $(seq 1 45); do
        if grep -qF 'recovery ended before configured recovery target was reached' "$work/incomplete.log"; then break; fi
        if psql -h "$work" -p 55432 -X -Atc 'SELECT 1' >/dev/null 2>&1; then exit 1; fi
        sleep 1
    done
    grep -F 'recovery ended before configured recovery target was reached' "$work/incomplete.log"
    if pg_isready -h "$work" -p 55432 -q; then exit 1; fi
fi
cp -R /evidence/base "$work/complete"
chmod 700 "$work/complete"
chmod -R u+rwX "$work/complete"
touch "$work/complete/recovery.signal"
cat >> "$work/complete/postgresql.auto.conf" <<EOF
restore_command = 'cp /evidence/wal/%f %p'
recovery_target_name = 'agenda_t029_custody'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
EOF
pg_ctl -D "$work/complete" -l "$work/complete.log" -o "-c listen_addresses='' -k $work -p 55432 -c archive_mode=off -c hot_standby=off" -t 45 -w start
actual=
for _ in $(seq 1 45); do
    actual=$(psql -h "$work" -p 55432 -X -v ON_ERROR_STOP=1 -Atc 'SELECT pg_is_in_recovery(), array_agg(id ORDER BY id) FROM custody_fixture;' 2>/dev/null) && break
    sleep 1
done
grep -F 'recovery stopping at restore point "agenda_t029_custody"' "$work/complete.log"
test "$actual" = 'f|{1,2}'
if [ "$mode" = incident ]; then printf 'CUSTODY_INCIDENT_VERIFIED rows=%s\n' "$actual"; fi
pg_ctl -D "$work/complete" -m fast -w stop
printf 'CUSTODY_REPLAY_PASS arch=%s uid=%s gid=%s segment=%s lsn=%s rows=%s\n' "$(uname -m)" "$(id -u)" "$(id -g)" "$segment" "$lsn" "$actual"
