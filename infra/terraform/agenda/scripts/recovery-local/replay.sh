#!/bin/bash
set -euo pipefail
export PGDATABASE=agenda_test
export PGUSER=agenda_test
mode="${2:-custody}"
case "$mode" in
    custody|incident) ;;
    *) exit 2 ;;
esac
mapfile -t receipt < /evidence/receipt
test "${#receipt[@]}" -eq 1
read -r segment lsn manifest_digest wal_digest system_id extra <<< "${receipt[0]}"
[[ "$segment" =~ ^[0-9A-F]{24}$ && "$lsn" =~ ^[0-9A-F]{1,8}/[0-9A-F]{1,8}$ ]]
[[ "$system_id" =~ ^[0-9]+$ && -z "$extra" ]]
[[ "$manifest_digest" =~ ^[0-9a-f]{64}$ && "$wal_digest" =~ ^[0-9a-f]{64}$ ]]
test "$(id -u)" -eq 65534
test "$(id -g)" -eq "$1"
test ! -w /evidence
work=$(mktemp -d /tmp/t029-readback.XXXXXX)
evidence=/evidence
case "${3:-plain}" in
    plain) test ! -w "/evidence/wal/$segment" ;;
    gzip)
        test ! -e /evidence/base
        test ! -e /evidence/wal
        evidence="$work/decoded"
        mkdir -p "$evidence/base" "$evidence/wal"
        # Reject a missing trailer even if gzip can emit the entire payload.
        decode() { gzip -dc -- "$1" > "$2"; }
        for artifact in /evidence/base.tar.gz "/evidence/$segment.gz"; do
            test -s "$artifact"
            head -c -1 "$artifact" > "$work/truncated.gz"
            if decode "$work/truncated.gz" /dev/null 2>"$work/truncated.log"; then
                echo 'CUSTODY_TRUNCATED_ACCEPTED' >&2
                exit 1
            fi
        done
        decode /evidence/base.tar.gz "$work/base.tar"
        tar -xf "$work/base.tar" -C "$evidence/base" --no-same-owner --no-same-permissions
        for file in /evidence/*.gz; do
            name=$(basename "$file" .gz)
            [[ "$name" =~ ^[0-9A-F]{24}$ ]] || continue
            decode "$file" "$evidence/wal/$name"
        done
        printf 'CUSTODY_GZIP_DECODED original_hidden=yes truncated_base=refused truncated_wal=refused\n'
        ;;
    *) exit 2 ;;
esac
test ! -e /var/lib/postgresql/18/docker/PG_VERSION
test "$(sha256sum "$evidence/base/backup_manifest" | cut -d' ' -f1)" = "$manifest_digest"
test "$(sha256sum "$evidence/wal/$segment" | cut -d' ' -f1)" = "$wal_digest"
pg_verifybackup "$evidence/base"
pg_waldump -p "$evidence/wal" --rmgr=XLOG "$segment" | grep -F 'RESTORE_POINT agenda_t029_custody'
if [ "$mode" = custody ]; then
    mkdir "$work/no-wal"
    cp -R "$evidence/base" "$work/replay"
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
cp -R "$evidence/base" "$work/complete"
chmod 700 "$work/complete"
chmod -R u+rwX "$work/complete"
touch "$work/complete/recovery.signal"
cat >> "$work/complete/postgresql.auto.conf" <<EOF
restore_command = 'cp $evidence/wal/%f %p'
recovery_target_name = 'agenda_t029_custody'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
EOF
pg_ctl -D "$work/complete" -l "$work/complete.log" -o "-c listen_addresses='' -k $work -p 55432 -c archive_mode=off -c hot_standby=off" -t 45 -w start
result=
for _ in $(seq 1 45); do
    result=$(psql -h "$work" -p 55432 -X -v ON_ERROR_STOP=1 -Atc '
        SELECT pg_last_wal_replay_lsn(), pg_last_wal_replay_lsn() - 1,
               (SELECT system_identifier FROM pg_control_system()),
               pg_is_in_recovery(), array_agg(id ORDER BY id)
        FROM custody_fixture;' 2>/dev/null) && break
    sleep 1
done
grep -F 'recovery stopping at restore point "agenda_t029_custody"' "$work/complete.log"
IFS='|' read -r replay_lsn preceding_lsn replay_system actual <<< "$result"
test "$actual" = 'f|{1,2}'
test -n "$preceding_lsn"
matches_target() {
    [[ -n "$replay_lsn" && "$replay_lsn" = "$1" && "$replay_system" = "$2" ]]
}
# The same rows and marker name cannot prove a different position or cluster.
if matches_target "$preceding_lsn" "$system_id" || matches_target "$lsn" "0"; then
    echo 'CUSTODY_INVALID_TARGET_ACCEPTED' >&2
    exit 1
fi
if ! matches_target "$lsn" "$system_id"; then
    printf 'CUSTODY_TARGET_MISMATCH expected=%s replayed=%s\n' "$lsn" "$replay_lsn" >&2
    exit 1
fi
printf 'CUSTODY_TARGET_VERIFIED replayed=%s previous_byte=refused foreign_cluster=refused\n' "$replay_lsn"
if [ "$mode" = incident ]; then printf 'CUSTODY_INCIDENT_VERIFIED rows=%s\n' "$actual"; fi
pg_ctl -D "$work/complete" -m fast -w stop
printf 'CUSTODY_REPLAY_PASS arch=%s uid=%s gid=%s segment=%s lsn=%s rows=%s\n' "$(uname -m)" "$(id -u)" "$(id -g)" "$segment" "$lsn" "$actual"
