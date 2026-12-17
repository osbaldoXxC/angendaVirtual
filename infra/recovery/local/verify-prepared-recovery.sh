#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/prepared-recovery.XXXXXX)
data="$work/data"
log="$work/postgres.log"
backup=/vault/base
archive=/vault/wal
decisions=/decisions
mode="${RPO_PREPARE_MODE:-archived}"
case "$mode" in
    archived|pending) ;;
    *) exit 2 ;;
esac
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
    local stop_lsn="$1" rollback_xid="$2" commit_xid="$3" start_lsn segment
    read -r start_lsn segment < <(
        sed -nE 's@^START WAL LOCATION: ([0-9A-F]+/[0-9A-F]+) \(file ([0-9A-F]{24})\)$@\1 \2@p' \
            "$backup/backup_label"
    )
    pg_waldump --quiet --path="$archive" --start="$start_lsn" --end="$stop_lsn" \
        --timeline="0x${segment:0:8}"
    local records xid
    for xid in "${rollback_xid}:rollback" "${commit_xid}:commit"; do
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
    local stop_lsn="$1" source_end_lsn="$2" timeline="$3" rollback_xid="$4" commit_xid="$5"
    local records
    records=$(pg_waldump --path="$archive" --start="$stop_lsn" --end="$source_end_lsn" \
        --timeline="0x$timeline" --rmgr=Transaction)
    grep -qF "desc: ABORT_PREPARED $rollback_xid:" <<<"$records"
    grep -qF "desc: COMMIT_PREPARED $commit_xid:" <<<"$records"
}

load_prepare_proof() {
    read -r origin_id stop_lsn stop_segment rollback_xid commit_xid source_end_lsn recoverable_at </vault/prepare-proof
    [[ "$origin_id" =~ ^[0-9]+$ && "$stop_lsn" =~ ^[0-9A-F]+/[0-9A-F]+$ ]]
    [[ "$source_end_lsn" =~ ^[0-9A-F]+/[0-9A-F]+$ && "$recoverable_at" =~ ^[0-9]{13}$ ]]
    [[ "$stop_segment" =~ ^[0-9A-F]{24}$ && "$rollback_xid" =~ ^[0-9]+$ && "$commit_xid" =~ ^[0-9]+$ ]]
    [[ "${RPO_PREPARE_RUN_ID:-}" =~ ^[0-9a-f]{32}$ ]]
    pg_verifybackup "$backup" >/dev/null
    check_archived_prepare "$stop_lsn" "$rollback_xid" "$commit_xid"
    if [ "$mode" = pending ]; then
        test "$source_end_lsn" = "$stop_lsn"
        [[ "${RPO_PREPARE_GRANT_GENERATION:-}" =~ ^[1-9][0-9]{0,8}$ ]]
        [[ "${RPO_PREPARE_GRANT_DEADLINE:-}" =~ ^[0-9]{13}$ ]]
    else
        check_archived_source_outcomes "$stop_lsn" "$source_end_lsn" "${stop_segment:0:8}" "$rollback_xid" "$commit_xid"
    fi
    archive_digest=$(prepared_archive_digest)
}

prepared_archive_digest() (
    cd /vault
    sha256sum -- prepare-proof base/backup_manifest wal/[0-9A-F]* | sha256sum | cut -d' ' -f1
)

decision_payload() {
    printf '%s\n' 'agenda-rpo-local-prepared-v2' "$mode" "$RPO_PREPARE_RUN_ID" "$origin_id" \
        "${stop_segment:0:8}" "$stop_lsn" "$archive_digest" "$1" "$2" "$3"
    if [ "$mode" = pending ]; then
        printf '%s\n' "$RPO_PREPARE_GRANT_GENERATION" "$RPO_PREPARE_GRANT_DEADLINE"
    fi
}

decision_batch_digest() {
    (
        cd "$decisions"
        sha256sum -- operator.pub rollback rollback.sig commit commit.sig | sha256sum | cut -d' ' -f1
    )
}

require_fresh_grant() {
    local observed
    observed=$(date -u +%s%3N)
    if ! [[ "$observed" =~ ^[0-9]{13}$ ]] || [ "$observed" -ge "$RPO_PREPARE_GRANT_DEADLINE" ]; then
        printf 'RPO_PREPARE_GRANT_EXPIRED\n' >&2
        return 1
    fi
}

sign_decision() {
    local label="$1" action="$2" gid="$3" xid="$4"
    local output="$decisions/$label"
    ( set -o noclobber; decision_payload "$action" "$gid" "$xid" >"$output" )
    openssl pkeyutl -sign -rawin -inkey "$work/operator.pem" -in "$output" -out "$output.sig"
}

sign_decisions() {
    load_prepare_proof
    if [ "$mode" = pending ]; then require_fresh_grant; fi
    openssl genpkey -algorithm ED25519 -out "$work/operator.pem"
    ( set -o noclobber; openssl pkey -in "$work/operator.pem" -pubout >"$decisions/operator.pub" )

    # These are the two prescribed outcomes of the disposable fixture.
    sign_decision rollback rollback rpo-pitr-rollback "$rollback_xid"
    sign_decision commit commit rpo-pitr-commit "$commit_xid"
    sign_decision wrong-xid rollback rpo-pitr-rollback "$commit_xid"
    sync -f "$decisions"
    if [ "$mode" = pending ]; then
        local publication_digest
        publication_digest=$(decision_batch_digest)
        require_fresh_grant
        printf 'RPO_PREPARE_TRUSTED_PUBLICATION %s\n' "$publication_digest"
    fi
    printf 'RPO_PREPARE_TRUSTED_KEY %s\n' "$(sha256sum "$decisions/operator.pub" | cut -d' ' -f1)"
}

matches_signed_decision() {
    local file="$1" signature="$2" action="$3" gid="$4" xid="$5"
    [ -f "$file" ] && [ -f "$signature" ] &&
        openssl pkeyutl -verify -rawin -pubin -inkey "$decisions/operator.pub" \
            -in "$file" -sigfile "$signature" >/dev/null 2>&1 &&
        cmp -s -- "$file" <(decision_payload "$action" "$gid" "$xid")
}

assert_prepared_binding() {
    local gid="$1" xid="$2"
    # The disposable fixture uses a fresh cluster, with XIDs in its initial epoch.
    test "$(sql -v gid="$gid" <<'SQL'
SELECT transaction FROM pg_prepared_xacts
WHERE gid = :'gid' AND owner = current_user AND database = current_database();
SQL
)" = "$xid"
}

verify_pending_publication() {
    local trusted_publication="${RPO_PREPARE_TRUSTED_PUBLICATION:-}"
    if ! [[ "$trusted_publication" =~ ^[0-9a-f]{64}$ ]] ||
        [ "$(decision_batch_digest)" != "$trusted_publication" ]
    then
        printf 'RPO_PREPARE_PUBLICATION_UNCONFIRMED\n' >&2
        return 1
    fi
}

verify_signed_decisions() {
    local trusted_key="${RPO_PREPARE_TRUSTED_KEY:-}"
    local another_run=00000000000000000000000000000001
    if [ "$RPO_PREPARE_RUN_ID" = "$another_run" ]; then another_run=00000000000000000000000000000002; fi
    [[ "$trusted_key" =~ ^[0-9a-f]{64}$ ]]
    test "$(sha256sum "$decisions/operator.pub" | cut -d' ' -f1)" = "$trusted_key"
    if [ "$mode" = pending ]; then
        if RPO_PREPARE_TRUSTED_PUBLICATION= verify_pending_publication 2>/dev/null; then
            printf 'A publication without acknowledgment was accepted\n' >&2
            return 1
        fi
        verify_pending_publication
        if RPO_PREPARE_GRANT_GENERATION="$((RPO_PREPARE_GRANT_GENERATION + 1))" \
            matches_signed_decision "$decisions/commit" "$decisions/commit.sig" commit rpo-pitr-commit "$commit_xid"
        then
            printf 'An obsolete generation was accepted\n' >&2
            return 1
        fi
    fi
    (cat "$decisions/rollback"; printf '\n') >"$work/tampered"
    if matches_signed_decision "$work/tampered" "$decisions/rollback.sig" rollback rpo-pitr-rollback "$rollback_xid" ||
        matches_signed_decision "$decisions/wrong-xid" "$decisions/wrong-xid.sig" rollback rpo-pitr-rollback "$rollback_xid" ||
        matches_signed_decision "$work/missing" "$decisions/rollback.sig" rollback rpo-pitr-rollback "$rollback_xid" ||
        RPO_PREPARE_RUN_ID="$another_run" matches_signed_decision "$decisions/rollback" "$decisions/rollback.sig" rollback rpo-pitr-rollback "$rollback_xid"
    then
        printf 'An invalid decision was accepted\n' >&2
        return 1
    fi
    matches_signed_decision "$decisions/rollback" "$decisions/rollback.sig" rollback rpo-pitr-rollback "$rollback_xid"
    matches_signed_decision "$decisions/commit" "$decisions/commit.sig" commit rpo-pitr-commit "$commit_xid"
    printf 'RPO_PREPARE_SIGNED_DECISION arch=%s altered=denied wrong_xid=denied missing=denied other_run=denied key=pinned\n' "$(uname -m)"
}

encode_file() { base64 -w 0 -- "$1" | tr '+/' '-_' | tr -d '='; }

publish_write_confirmation() {
    test "$mode" = pending
    test ! -w /vault
    test ! -w "$decisions"
    load_prepare_proof
    verify_signed_decisions
    require_fresh_grant

    local decision_signature decision_digest published_at
    decision_signature=$(encode_file "$decisions/commit.sig")
    decision_digest=$(
        { cat "$decisions/commit"; printf '%s' "$decision_signature"; } | sha256sum | cut -d' ' -f1
    )
    published_at=$(date -u +%s%3N)
    if [ "$published_at" -lt "$recoverable_at" ] || [ "$published_at" -ge "$RPO_PREPARE_GRANT_DEADLINE" ]; then
        return 1
    fi
    openssl genpkey -algorithm ED25519 -out "$work/custody.pem"
    (
        set -o noclobber
        openssl pkey -in "$work/custody.pem" -pubout >/confirmation/custody.pub
        printf '%s\n' 'agenda-rpo-local-write-custody-v1' "$decision_digest" "$recoverable_at" "$published_at" \
            >/confirmation/custody
    )
    openssl pkeyutl -sign -rawin -inkey "$work/custody.pem" -in /confirmation/custody -out /confirmation/custody.sig
    sync -f /confirmation
    openssl pkeyutl -verify -rawin -pubin -inkey /confirmation/custody.pub \
        -in /confirmation/custody -sigfile /confirmation/custody.sig >/dev/null
    verify_pending_publication
    require_fresh_grant

    printf 'RPO_WRITE_RECOVERABLE %s %s\n' "$recoverable_at" "$published_at"
    printf 'RPO_WRITE_DECISION %s %s %s\n' "$(encode_file "$decisions/commit")" \
        "$decision_signature" "$(encode_file "$decisions/operator.pub")"
    printf 'RPO_WRITE_CUSTODY %s %s %s\n' "$(encode_file /confirmation/custody)" \
        "$(encode_file /confirmation/custody.sig)" "$(encode_file /confirmation/custody.pub)"
}

verify_certified_custody() {
    local custody_key="${RPO_WRITE_CUSTODY_KEY:-}"
    local observed="${RPO_WRITE_RECOVERY_OBSERVED_MS:-$(date -u +%s%3N)}"
    local decision_digest
    local -a receipt
    [[ "$custody_key" =~ ^[0-9a-f]{64}$ && "$observed" =~ ^[0-9]{13}$ ]]
    test ! -w /confirmation
    test "$custody_key" != "$RPO_PREPARE_TRUSTED_KEY"
    test "$(sha256sum /confirmation/custody.pub | cut -d' ' -f1)" = "$custody_key"
    openssl pkeyutl -verify -rawin -pubin -inkey /confirmation/custody.pub \
        -in /confirmation/custody -sigfile /confirmation/custody.sig >/dev/null
    mapfile -t receipt </confirmation/custody
    test "${#receipt[@]}" -eq 4
    test "${receipt[0]}" = agenda-rpo-local-write-custody-v1

    decision_digest=$(
        { cat "$decisions/commit"; encode_file "$decisions/commit.sig"; } | sha256sum | cut -d' ' -f1
    )
    test "${receipt[1]}" = "$decision_digest"
    test "${receipt[2]}" = "$recoverable_at"
    local published_at="${receipt[3]}"
    [[ "$published_at" =~ ^[0-9]{13}$ ]]
    test "$published_at" -ge "$recoverable_at"
    test "$published_at" -le "$observed"
    test "$published_at" -lt "$RPO_PREPARE_GRANT_DEADLINE"
    test "$((published_at - recoverable_at))" -lt 2700000
    if [ "$observed" -ge "$RPO_PREPARE_GRANT_DEADLINE" ]; then
        printf 'RPO_WRITE_LATE_RECOVERY certified_before_expiry=1 new_authorization=0\n'
    fi
}

resolve_pending_decisions() {
    local scenario="$1"
    assert_prepared_binding rpo-pitr-rollback "$rollback_xid"
    assert_prepared_binding rpo-pitr-commit "$commit_xid"
    if [ "$scenario" = certified ]; then
        verify_certified_custody
    else
        require_fresh_grant
    fi
    printf 'RPO_PREPARE_PRECOMMIT arch=%s archive=verified decision=published generation_change=denied missing_ack=denied origin_commit=0\n' "$(uname -m)"
    sql -c "ROLLBACK PREPARED 'rpo-pitr-rollback'" >/dev/null
    if [ "$scenario" != certified ]; then require_fresh_grant; fi
    sql -c "COMMIT PREPARED 'rpo-pitr-commit'" >/dev/null
}

# This verifier operates on the isolated restored fixture with no other writers.
recovered_disposition() {
    local request="$1" gid="$2" xid="$3"
    sql -v request="$request" -v gid="$gid" -v xid="$xid" <<'SQL'
WITH fixture AS (
    SELECT pg_xact_status(:'xid'::xid8) AS status,
        EXISTS (SELECT FROM pg_prepared_xacts
            WHERE gid = :'gid' OR transaction::text = :'xid') AS has_prepared,
        EXISTS (SELECT FROM pg_prepared_xacts WHERE gid = :'gid'
            AND transaction::text = :'xid' AND owner = current_user
            AND database = current_database()) AS valid_prepared,
        EXISTS (SELECT FROM rpo_prepared_fixture WHERE id = :'request'::int) AS has_row,
        (SELECT xid FROM rpo_prepared_receipt WHERE request_id = :'request'::int) AS receipt_xid,
        EXISTS (SELECT FROM rpo_prepared_outbox WHERE request_id = :'request'::int) AS has_outbox
)
SELECT CASE
    WHEN NOT has_row AND receipt_xid IS NULL AND NOT has_outbox
        AND valid_prepared AND status = 'in progress' THEN 'prepared'
    WHEN NOT has_row AND receipt_xid IS NULL AND NOT has_outbox
        AND NOT has_prepared AND status = 'aborted' THEN 'aborted'
    WHEN has_row AND receipt_xid = :'xid'::xid8 AND has_outbox
        AND NOT has_prepared AND status = 'committed' THEN 'committed'
    ELSE 'conflict'
END
FROM fixture;
SQL
}

resolve_next_archived_decision() {
    local rollback_disposition commit_disposition
    rollback_disposition=$(recovered_disposition 1 rpo-pitr-rollback "$rollback_xid") || return 1
    commit_disposition=$(recovered_disposition 2 rpo-pitr-commit "$commit_xid") || return 1
    case "$rollback_disposition/$commit_disposition" in
        prepared/prepared|aborted/prepared|aborted/committed) ;;
        *)
            printf 'RPO_PREPARE_CONFLICT rollback=%s commit=%s\n' \
                "$rollback_disposition" "$commit_disposition" >&2
            return 1
            ;;
    esac
    if [ "$rollback_disposition" = prepared ]; then
        sql -c "ROLLBACK PREPARED 'rpo-pitr-rollback'" >/dev/null || return 1
        return 0
    fi
    if [ "$commit_disposition" = prepared ]; then
        sql -c "COMMIT PREPARED 'rpo-pitr-commit'" >/dev/null || return 1
    fi
}

restart_fixture() {
    pg_ctl -D "$data" -m immediate -w -t 20 stop >/dev/null
    start
}

assert_archived_dispositions() {
    test "$(recovered_disposition 1 rpo-pitr-rollback "$rollback_xid")" = "$1"
    test "$(recovered_disposition 2 rpo-pitr-commit "$commit_xid")" = "$2"
}

exercise_archived_replay() {
    verify_signed_decisions
    resolve_next_archived_decision
    restart_fixture
    assert_archived_dispositions aborted prepared

    verify_signed_decisions
    resolve_next_archived_decision
    restart_fixture
    assert_archived_dispositions aborted committed

    verify_signed_decisions
    resolve_next_archived_decision
    assert_archived_dispositions aborted committed
    printf 'RPO_PREPARE_REPLAY arch=%s partial_restart=recovered committed_restart=recovered replay=verified\n' "$(uname -m)"
}

exercise_conflicting_recovery() {
    verify_signed_decisions
    # Deliberately diverge from the signed outcome inside this disposable fixture.
    sql -c "COMMIT PREPARED 'rpo-pitr-rollback'" >/dev/null
    restart_fixture
    local result
    if result=$(resolve_next_archived_decision 2>&1); then
        printf 'A contradictory resolution was accepted\n' >&2
        return 1
    fi
    grep -qxF 'RPO_PREPARE_CONFLICT rollback=committed commit=prepared' <<<"$result"
    assert_archived_dispositions committed prepared
    printf 'RPO_PREPARE_REPLAY_CONFLICT arch=%s contradictory_commit=denied other_preparation=preserved\n' "$(uname -m)"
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

    local rollback_xid commit_xid stop_lsn stop_segment source_end_lsn recoverable_at
    recoverable_at=$(sql -c 'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint')
    [[ "$recoverable_at" =~ ^[0-9]{13}$ ]]
    rollback_xid=$(prepare_request 1 rpo-pitr-rollback)
    commit_xid=$(prepare_request 2 rpo-pitr-commit)
    [[ "$rollback_xid" =~ ^[0-9]+$ && "$commit_xid" =~ ^[0-9]+$ ]]
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'
    stop_lsn=$(sql -c "SELECT pg_create_restore_point('rpo_after_prepare')")
    stop_segment=$(archive_through "$stop_lsn")
    check_archived_prepare "$stop_lsn" "$rollback_xid" "$commit_xid"

    local source_outcomes=rollback,commit
    if [ "$mode" = pending ]; then
        test "$(prepared_gids)" = $'rpo-pitr-commit\nrpo-pitr-rollback'
        source_end_lsn="$stop_lsn"
        source_outcomes=pending,pending
    else
        sql -c "ROLLBACK PREPARED 'rpo-pitr-rollback'" >/dev/null
        sql -c "COMMIT PREPARED 'rpo-pitr-commit'" >/dev/null
        test "$(effects 1)" = '0|0|0'
        test "$(effects 2)" = '1|1|1'
        source_end_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
        archive_through "$source_end_lsn" >/dev/null
        check_archived_source_outcomes "$stop_lsn" "$source_end_lsn" "${stop_segment:0:8}" "$rollback_xid" "$commit_xid"
    fi
    printf '%s %s %s %s %s %s %s\n' "$(cluster_id)" "$stop_lsn" "$stop_segment" \
        "$rollback_xid" "$commit_xid" "$source_end_lsn" "$recoverable_at" >/vault/prepare-proof
    sync -f /vault
    if [ "$mode" = pending ]; then
        printf 'RPO_WRITE_ORIGIN %s %s %s %s %s\n' "$(cluster_id)" "${stop_segment:0:8}" \
            "$stop_lsn" "$(prepared_archive_digest)" "$commit_xid"
    fi
    printf 'RPO_PREPARE_ARCHIVED arch=%s stop_lsn=%s source_outcomes=%s\n' "$(uname -m)" "$stop_lsn" "$source_outcomes"
}

restore_backup() {
    local scenario="$1"
    load_prepare_proof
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
    test "$(prepared_gids)" = $'rpo-pitr-commit\nrpo-pitr-rollback'
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'

    restart_fixture
    test "$(prepared_gids)" = $'rpo-pitr-commit\nrpo-pitr-rollback'
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '0|0|0'
    printf 'RPO_PREPARE_RECOVERED arch=%s stop_lsn=%s timeline=%s prepared=2 visible=0 restart=preserved\n' \
        "$(uname -m)" "$stop_lsn" "$timeline"

    if [ "$scenario" = conflict ]; then
        exercise_conflicting_recovery
        return
    fi
    if [ "$mode" = archived ]; then
        exercise_archived_replay
    else
        verify_signed_decisions
        resolve_pending_decisions "$scenario"
    fi
    test -z "$(prepared_gids)"
    test "$(effects 1)" = '0|0|0'
    test "$(effects 2)" = '1|1|1'
    test "$(sql -c 'SELECT xid FROM rpo_prepared_receipt WHERE request_id = 2')" = "$commit_xid"
    test "$(sql -v xid="$rollback_xid" <<'SQL'
SELECT pg_xact_status(:'xid'::xid8);
SQL
)" = aborted
    printf 'RPO_PREPARE_ADJUDICATED arch=%s committed=1 rolled_back=1 receipts=1 outbox=1\n' "$(uname -m)"
}

case "$1" in
    source) source_backup ;;
    sign) sign_decisions ;;
    custody) publish_write_confirmation ;;
    restore) restore_backup normal ;;
    restore-certified) test "$mode" = pending; restore_backup certified ;;
    restore-conflict) test "$mode" = archived; restore_backup conflict ;;
    *) exit 2 ;;
esac
