#!/usr/bin/env bash
set -euo pipefail

export LC_ALL=C
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d /work/authority.XXXXXX)
export PGHOST="$work" PGPORT=55432 PGDATABASE=postgres PGUSER=postgres

data="$work/data"
log="$work/postgres.log"
backup=/evidence/base
archive=/evidence/wal
mode=$1

cleanup() {
    local status=$?
    if [ "$status" -ne 0 ]; then
        tail -30 "$log" >&2 || true
    fi
    if pg_ctl -D "$data" status >/dev/null 2>&1; then
        pg_ctl -D "$data" -m fast -w stop >/dev/null
    fi
}
trap cleanup EXIT

sql() { psql -X -At -v ON_ERROR_STOP=1 "$@"; }
start() {
    local sockets="$work"
    if [ -d /custody-socket ]; then sockets="$work,/custody-socket"; fi
    pg_ctl -D "$data" -l "$log" -o "-c listen_addresses='' -k $sockets -p $PGPORT" -t 40 -w start >/dev/null
}
generation() { sql -c 'SELECT generation FROM rpo_write_authority WHERE singleton'; }
system_id() { sql -c 'SELECT system_identifier FROM pg_control_system()'; }
server_time() { sql -c 'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint'; }
timeline() { sql -c 'SELECT LEFT(pg_walfile_name(pg_current_wal_insert_lsn()), 8)'; }
pg_switch() { sql -c 'SELECT pg_switch_wal()' >/dev/null; }

session_count() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v session="$1" <<'SQL'
SELECT count(*) FROM auth_sessions
WHERE id = :'session'::uuid AND user_id = :'owner'::uuid
  AND revoked_at IS NULL AND access_expires_at > clock_timestamp()
  AND expires_at > clock_timestamp();
SQL
}

link_state() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v link="$1" -v assistant="$2" <<'SQL'
SELECT status::text || ':' || revision
FROM owner_assistant_links
WHERE id = :'link'::uuid AND owner_id = :'owner'::uuid
  AND assistant_id = :'assistant'::uuid;
SQL
}

seed_reminders() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v appointment="$RPO_FIXTURE_APPOINTMENT" \
        -v expired="$RPO_FIXTURE_EXPIRED_REMINDER" -v uncertain="$RPO_FIXTURE_UNCERTAIN_REMINDER" \
        -v future="$RPO_FIXTURE_FUTURE_REMINDER" <<'SQL' >/dev/null
INSERT INTO scheduled_reminders(id, owner_id, appointment_id, revision, recipient_id, due_at, created_at, confirmed_at)
SELECT id, :'owner'::uuid, :'appointment'::uuid, 1, :'owner'::uuid,
       current_timestamp + delay, current_timestamp, current_timestamp
FROM (VALUES (:'expired'::uuid, interval '5 seconds'), (:'uncertain'::uuid, interval '1 hour'),
             (:'future'::uuid, interval '2 hours')) AS fixture(id, delay);
INSERT INTO reminder_outbox(id, reminder_id, created_at)
SELECT id, id, current_timestamp FROM scheduled_reminders
WHERE id IN (:'expired'::uuid, :'uncertain'::uuid, :'future'::uuid);
SQL
}

seed_push_devices() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v removedSession="$RPO_FIXTURE_TARGET" \
        -v activeSession="$RPO_FIXTURE_CONTROL" -v assistant="$RPO_FIXTURE_CONTROL_ASSISTANT" \
        -v assistantSession="$RPO_FIXTURE_CONTROL_ASSISTANT_SESSION" -v device="$RPO_FIXTURE_PUSH_DEVICE" \
        -v removed="$RPO_FIXTURE_PUSH_REMOVED" -v explicit="$RPO_FIXTURE_PUSH_EXPLICIT" \
        -v control="$RPO_FIXTURE_PUSH_CONTROL" <<'SQL' >/dev/null
INSERT INTO push_devices (
    id, user_id, session_id, device_id, token_digest, token_ciphertext, token_nonce, token_tag, consented_at
)
SELECT id, owner_id, session_id, :'device'::uuid, repeat(digest, 64),
       decode('cafe', 'hex'), decode(repeat('ab', 12), 'hex'), decode(repeat('cd', 16), 'hex'), clock_timestamp()
FROM (VALUES
    (:'removed'::uuid, :'owner'::uuid, :'removedSession'::uuid, 'a'),
    (:'explicit'::uuid, :'owner'::uuid, :'activeSession'::uuid, 'b'),
    (:'control'::uuid, :'assistant'::uuid, :'assistantSession'::uuid, 'c')
) AS fixture(id, owner_id, session_id, digest);
SQL
}

push_state() {
    sql -v removed="$RPO_FIXTURE_PUSH_REMOVED" -v explicit="$RPO_FIXTURE_PUSH_EXPLICIT" \
        -v control="$RPO_FIXTURE_PUSH_CONTROL" <<'SQL'
SELECT string_agg(
    CASE
      WHEN revoked_at IS NULL AND token_digest IS NOT NULL AND token_ciphertext IS NOT NULL
           AND token_nonce IS NOT NULL AND token_tag IS NOT NULL THEN 'active'
      WHEN revoked_at IS NOT NULL AND token_digest IS NULL AND token_ciphertext IS NULL
           AND token_nonce IS NULL AND token_tag IS NULL THEN 'cleared'
      ELSE 'inconsistent'
    END, '|' ORDER BY CASE id WHEN :'removed'::uuid THEN 1 WHEN :'explicit'::uuid THEN 2 ELSE 3 END
)
FROM push_devices
WHERE id IN (:'removed'::uuid, :'explicit'::uuid, :'control'::uuid);
SQL
}

apply_push_device_revocation() {
    sql -v owner="$1" -v revokedMs="$2" -v row="$RPO_FIXTURE_PUSH_EXPLICIT" \
        -v session="$RPO_FIXTURE_CONTROL" -v device="$RPO_FIXTURE_PUSH_DEVICE" \
        -v audit="$RPO_FIXTURE_PUSH_AUDIT" -f /reconcile-push-device.sql
}

record_uncertain_reminder() {
    sql -v expired="$RPO_FIXTURE_EXPIRED_REMINDER" -v uncertain="$RPO_FIXTURE_UNCERTAIN_REMINDER" <<'SQL'
WITH touched AS (
    UPDATE reminder_outbox SET delivery_attempted_at = clock_timestamp()
    WHERE id = :'uncertain'::uuid AND dispatched_at IS NULL AND delivery_attempted_at IS NULL
    RETURNING delivery_attempted_at
)
SELECT floor(extract(epoch FROM r.due_at) * 1000)::bigint || ' ' ||
       floor(extract(epoch FROM touched.delivery_attempted_at) * 1000)::bigint
FROM scheduled_reminders r CROSS JOIN touched WHERE r.id = :'expired'::uuid;
SQL
}

backup_wal_start() {
    sed -nE 's@^START WAL LOCATION: ([0-9A-F]+/[0-9A-F]+) \(file ([0-9A-F]{24})\)$@\1 \2@p' "$backup/backup_label"
}

wal_chain_segments() {
    local first="$1" last="$2"
    [[ "$first" =~ ^[[:xdigit:]]{24}$ && "$last" =~ ^[[:xdigit:]]{24}$ ]] || return 1
    [[ "${first:0:8}" == "${last:0:8}" ]] || return 1
    local first_slot=$((16#${first:16:8})) last_slot=$((16#${last:16:8}))
    # The disposable cluster always starts with 16 MiB WAL segments.
    (( first_slot < 256 && last_slot < 256 )) || return 1
    local start=$((16#${first:8:8} * 256 + first_slot)) end=$((16#${last:8:8} * 256 + last_slot))
    (( end >= start + 2 && end - start < 16 )) || return 1
    local position
    for ((position = start; position <= end; position++)); do
        printf '%s%08X%08X\n' "${first:0:8}" "$((position / 256))" "$((position % 256))"
    done
}

wal_chain_digest() {
    local directory="$1" segments="$2"
    (
        cd -- "$directory" || exit 1
        local segment
        while IFS= read -r segment; do
            test -f "$segment" || exit 1
            test "$(stat -c '%s' -- "$segment")" = 16777216 || exit 1
            sha256sum -- "$segment" || exit 1
        done <<<"$segments"
    ) | sha256sum | cut -d' ' -f1
}

read_wal_chain() {
    local directory="$1" start_lsn="$2" start_segment="$3" end_lsn="$4"
    pg_waldump --quiet --path="$directory" --start="$start_lsn" --end="$end_lsn" --timeline="0x${start_segment:0:8}"
}

verify_wal_chain() {
    local directory="$1" digest="$2" segments="$3" start_lsn="$4" start_segment="$5" end_lsn="$6"
    local actual
    actual=$(wal_chain_digest "$directory" "$segments") || return 1
    test "$actual" = "$digest" || return 1
    read_wal_chain "$directory" "$start_lsn" "$start_segment" "$end_lsn"
}

write_recovery_marker() {
    sql -q -v marker="$1" <<'SQL'
BEGIN;
SET LOCAL synchronous_commit = 'local';
INSERT INTO rpo_fixture_recovery_markers (id, generation, recorded_at_ms)
SELECT :'marker'::uuid, generation, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
FROM rpo_write_authority WHERE singleton
RETURNING recorded_at_ms || ' ' || pg_current_xact_id();
COMMIT;
SQL
}

read_recovery_marker() {
    sql -v marker="$1" <<'SQL'
SELECT generation || '|' || recorded_at_ms
FROM rpo_fixture_recovery_markers WHERE id = :'marker'::uuid;
SQL
}

store_fixture_cursor() {
    sql -q -v epoch="$RPO_FIXTURE_EVIDENCE_EPOCH" -v sequence="$1" -v recoveredMs="$2" <<'SQL'
UPDATE rpo_write_authority
SET evidence_epoch = :'epoch', evidence_sequence = :'sequence'::bigint,
    evidence_recoverable_at_ms = :'recoveredMs'::bigint
WHERE singleton AND generation = 0;
SQL
}

fixture_cursor() {
    sql -F ' ' -c '
SELECT evidence_epoch, generation, evidence_sequence, evidence_recoverable_at_ms
FROM rpo_write_authority WHERE singleton'
}

marker_commit_records() {
    local first_lsn="$1" last_lsn="$2" timeline_id="$3" xid="$4"
    pg_waldump --path="$archive" --start="$first_lsn" --end="$last_lsn" --timeline="0x$timeline_id" \
        --rmgr=Transaction --xid="$xid"
}

reject_broken_wal_chains() {
    local segments="$1" start_lsn="$2" start_segment="$3" end_lsn="$4"
    local end_segment="$5" digest="$6"
    local variant="$work/broken-wal" actual
    local -a files
    mapfile -t files <<<"$segments"
    mkdir "$variant"
    local segment
    for segment in "${files[@]}"; do
        if [ "$segment" != "${files[1]}" ]; then
            cp --reflink=auto -- "$archive/$segment" "$variant/$segment"
        fi
    done
    cmp -- "$archive/$end_segment" "$variant/$end_segment"
    if verify_wal_chain "$variant" "$digest" "$segments" "$start_lsn" "$start_segment" "$end_lsn" >/dev/null 2>&1; then
        return 1
    fi

    cp --reflink=auto -- "$archive/${files[1]}" "$variant/${files[1]}"
    verify_wal_chain "$variant" "$digest" "$segments" "$start_lsn" "$start_segment" "$end_lsn"
    printf '\377' | dd of="$variant/${files[1]}" bs=1 count=1 conv=notrunc status=none
    cmp -- "$archive/$end_segment" "$variant/$end_segment"
    actual=$(wal_chain_digest "$variant" "$segments")
    test "$actual" != "$digest"
    if verify_wal_chain "$variant" "$actual" "$segments" "$start_lsn" "$start_segment" "$end_lsn" >/dev/null 2>&1; then
        return 1
    fi

    printf 'AUTHORITY_WAL_CHAIN segments=%s missing=denied corrupt=denied marker=unchanged\n' "${#files[@]}"
}

commit_fixture_appointment() {
    sql -q -v owner="$RPO_FIXTURE_OWNER" -v calendar="$RPO_FIXTURE_CALENDAR" \
        -v appointment="$RPO_FIXTURE_APPOINTMENT" -v assistant="$RPO_FIXTURE_ASSISTANT" \
        -v controlAssistant="$RPO_FIXTURE_CONTROL_ASSISTANT" <<'SQL'
BEGIN;
INSERT INTO timed_appointments (
    id, owner_id, calendar_id, title, reason, place, modality, priority,
    visibility, time_zone, starts_at, created_at
) VALUES (:'appointment'::uuid, :'owner'::uuid, :'calendar'::uuid,
    'Synthetic shared appointment', 'Synthetic reason', 'Synthetic place', 'VIRTUAL', 'NORMAL',
    'SHARED', 'UTC', current_timestamp + interval '1 day', current_timestamp);
INSERT INTO timed_appointment_requests (owner_id, request_key, payload_digest, appointment_id)
VALUES (:'owner'::uuid, :'appointment'::uuid, repeat('a', 64), :'appointment'::uuid);
INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
VALUES (:'appointment'::uuid, :'appointment'::uuid, :'owner'::uuid, :'owner'::uuid, 'CREATE', current_timestamp);
INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
SELECT id, owner_id, version, owner_id, 'CREATE', created_at, to_jsonb(a)
FROM timed_appointments a WHERE id = :'appointment'::uuid;
INSERT INTO appointment_assignments (id, appointment_id, owner_id, assignee_id, link_revision, created_at)
SELECT assignee, :'appointment'::uuid, :'owner'::uuid, assignee, 1, current_timestamp
FROM (VALUES (:'assistant'::uuid), (:'controlAssistant'::uuid)) AS fixture(assignee);
SELECT pg_current_xact_id();
COMMIT;
SQL
}

confirmed_appointment_xid() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v appointment="$RPO_FIXTURE_APPOINTMENT" <<'SQL'
SELECT a.xmin::text
FROM timed_appointments a
JOIN timed_appointment_requests r ON r.appointment_id = a.id AND r.owner_id = a.owner_id
JOIN timed_appointment_audit l ON l.id = a.id AND l.appointment_id = a.id AND l.owner_id = a.owner_id
JOIN timed_appointment_revisions v ON v.appointment_id = a.id AND v.owner_id = a.owner_id AND v.version = a.version
WHERE a.id = :'appointment'::uuid AND a.owner_id = :'owner'::uuid
  AND a.version = 1 AND a.deleted_at IS NULL AND a.title = 'Synthetic shared appointment'
  AND r.request_key = a.id AND r.payload_digest = repeat('a', 64)
  AND l.actor_id = a.owner_id AND l.operation = 'CREATE'
  AND v.actor_id = a.owner_id AND v.operation = 'CREATE' AND v.snapshot = to_jsonb(a)
  AND a.xmin = r.xmin AND a.xmin = l.xmin AND a.xmin = v.xmin
  AND (SELECT count(*) FROM appointment_assignments x
       WHERE x.appointment_id = a.id AND x.owner_id = a.owner_id AND x.xmin = a.xmin) = 2
  AND pg_xact_status(a.xmin::text::xid8) = 'committed';
SQL
}

create_source() {
    if [ -d /custody-socket ]; then
        umask 077
        printf '%s\n' "$RPO_FIXTURE_SOURCE_PASSWORD" >"$work/initdb-password"
        initdb -D "$data" --no-locale --auth=scram-sha-256 --wal-segsize=16 \
            --pwfile="$work/initdb-password" >/dev/null
        rm "$work/initdb-password"
        export PGPASSWORD="$RPO_FIXTURE_SOURCE_PASSWORD"
    else
        initdb -D "$data" --no-locale --auth=trust --wal-segsize=16 >/dev/null
    fi
    cat >>"$data/postgresql.auto.conf" <<EOF
archive_mode = on
archive_command = 'cp %p $archive/%f'
EOF
    start
    createdb agenda_test
    export PGDATABASE=agenda_test
    if [ -d /migrations ]; then
        for migration in /migrations/*/migration.sql; do
            sql -q -f "$migration" >/dev/null
        done
    else
        sql -f /users.sql -f /sessions.sql -f /links.sql -f /authority.sql -f /evidence-cursor.sql >/dev/null
    fi
    sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" \
        -v control="$RPO_FIXTURE_CONTROL" -v link="$RPO_FIXTURE_LINK" \
        -v assistant="$RPO_FIXTURE_ASSISTANT" -v controlLink="$RPO_FIXTURE_CONTROL_LINK" \
        -v controlAssistant="$RPO_FIXTURE_CONTROL_ASSISTANT" \
        -v targetDigest="$RPO_FIXTURE_TARGET_DIGEST" -v controlDigest="$RPO_FIXTURE_CONTROL_DIGEST" <<'SQL' >/dev/null
INSERT INTO users(id) VALUES (:'owner'::uuid), (:'assistant'::uuid), (:'controlAssistant'::uuid);
INSERT INTO owner_assistant_links(id, owner_id, assistant_id, status, revision)
VALUES (:'link'::uuid, :'owner'::uuid, :'assistant'::uuid, 'ACTIVE', 1),
       (:'controlLink'::uuid, :'owner'::uuid, :'controlAssistant'::uuid, 'ACTIVE', 1);
INSERT INTO auth_sessions (
    id, user_id, refresh_family_id, access_token_digest, access_issued_at,
    access_expires_at, created_at, expires_at
)
SELECT session_id, :'owner'::uuid, session_id,
       digest, current_timestamp, current_timestamp + interval '10 minutes',
       current_timestamp, current_timestamp + interval '1 day'
FROM (VALUES (:'target'::uuid, :'targetDigest'), (:'control'::uuid, :'controlDigest')) AS test(session_id, digest);
SQL

    if [ -d /migrations ]; then
        sql -v owner="$RPO_FIXTURE_OWNER" -v calendar="$RPO_FIXTURE_CALENDAR" \
            -v assistant="$RPO_FIXTURE_ASSISTANT" -v controlAssistant="$RPO_FIXTURE_CONTROL_ASSISTANT" \
            -v assistantSession="$RPO_FIXTURE_ASSISTANT_SESSION" -v controlAssistantSession="$RPO_FIXTURE_CONTROL_ASSISTANT_SESSION" \
            -v assistantDigest="$RPO_FIXTURE_ASSISTANT_DIGEST" -v controlAssistantDigest="$RPO_FIXTURE_CONTROL_ASSISTANT_DIGEST" \
            -v deletedAppointment="$RPO_FIXTURE_DELETED_APPOINTMENT" \
            -v deletedAssignment="$RPO_FIXTURE_DELETED_ASSIGNMENT" -v deletedReminder="$RPO_FIXTURE_DELETED_REMINDER" <<'SQL' >/dev/null
INSERT INTO auth_sessions (
    id, user_id, refresh_family_id, access_token_digest, access_issued_at,
    access_expires_at, created_at, expires_at
)
SELECT session_id, user_id, session_id, digest, current_timestamp,
       current_timestamp + interval '10 minutes', current_timestamp, current_timestamp + interval '1 day'
FROM (VALUES
    (:'assistantSession'::uuid, :'assistant'::uuid, :'assistantDigest'),
    (:'controlAssistantSession'::uuid, :'controlAssistant'::uuid, :'controlAssistantDigest')
) AS fixture(session_id, user_id, digest);
INSERT INTO calendars(id, owner_id) VALUES (:'calendar'::uuid, :'owner'::uuid);
INSERT INTO timed_appointments (
    id, owner_id, calendar_id, title, reason, place, modality, priority,
    visibility, time_zone, starts_at, created_at
) SELECT
    :'deletedAppointment'::uuid, :'owner'::uuid, :'calendar'::uuid,
    'Synthetic shared appointment', 'Synthetic reason', 'Synthetic place', 'VIRTUAL', 'NORMAL',
    'SHARED', 'UTC', current_timestamp + interval '1 day', current_timestamp;
INSERT INTO appointment_assignments (id, appointment_id, owner_id, assignee_id, link_revision, created_at)
VALUES (:'deletedAssignment'::uuid, :'deletedAppointment'::uuid, :'owner'::uuid,
        :'controlAssistant'::uuid, 1, clock_timestamp());
INSERT INTO scheduled_reminders (id, owner_id, appointment_id, revision, recipient_id, due_at, created_at)
VALUES (:'deletedReminder'::uuid, :'owner'::uuid, :'deletedAppointment'::uuid, 1,
        :'controlAssistant'::uuid, clock_timestamp() + interval '2 hours', clock_timestamp());
INSERT INTO reminder_outbox (id, reminder_id, created_at)
VALUES (:'deletedReminder'::uuid, :'deletedReminder'::uuid, clock_timestamp());
SQL
        seed_push_devices
    fi

    sql <<'SQL' >/dev/null
CREATE TABLE rpo_fixture_recovery_markers (
    id uuid PRIMARY KEY,
    generation bigint NOT NULL,
    recorded_at_ms bigint NOT NULL
);
SQL
    pg_basebackup -D "$backup" -X stream --checkpoint=fast --no-password
    pg_verifybackup "$backup" >/dev/null
    pg_switch
    sql -c "SELECT pg_create_restore_point('authority_chain_intermediate')" >/dev/null
    pg_switch
    local original_id original_timeline original_generation recoverable_at marker_xid appointment_xid
    local newer_at newer_xid newer_flush_lsn records external_lsn
    local restore_lsn restore_segment revoked_generation revoked_at link_revision revocation_segment
    local marker_dump manifest_hash wal_hash start_lsn start_segment segments
    original_id=$(system_id)
    original_timeline=$(timeline)
    original_generation=$(generation)
    if [ -d /migrations ]; then
        appointment_xid=$(commit_fixture_appointment)
        [[ "$appointment_xid" =~ ^[0-9]+$ ]]
        test "$(confirmed_appointment_xid)" = "$appointment_xid"
    fi
    read -r recoverable_at marker_xid <<<"$(write_recovery_marker "$RPO_FIXTURE_RECOVERY_MARKER")"
    [[ "$marker_xid" =~ ^[0-9]+$ ]]
    store_fixture_cursor 1 "$recoverable_at"
    if [ -d /migrations ]; then seed_reminders; fi
    read -r restore_lsn restore_segment <<<"$(sql -c "
        WITH marker AS MATERIALIZED (SELECT pg_create_restore_point('authority_before_revocation') AS lsn)
        SELECT lsn || ' ' || pg_walfile_name(lsn) FROM marker
    ")"
    pg_switch

    if [ -d /migrations ]; then
        read -r start_lsn start_segment <<<"$(backup_wal_start)"
        local appointment_records
        appointment_records=$(pg_waldump --path="$archive" --start="$start_lsn" --end="$restore_lsn" \
            --timeline="0x$original_timeline" --xid="$appointment_xid" --rmgr=Transaction)
        grep -qF 'desc: COMMIT ' <<<"$appointment_records"
        printf 'AUTHORITY_APPOINTMENT_CONFIRMED xid=%s commit_in_archive=1\n' "$appointment_xid"
    fi

    read -r newer_at newer_xid <<<"$(write_recovery_marker "$RPO_FIXTURE_NEWER_MARKER")"
    [[ "$newer_xid" =~ ^[0-9]+$ ]]
    test "$newer_at" -gt "$recoverable_at"
    test "$(read_recovery_marker "$RPO_FIXTURE_NEWER_MARKER")" = "$original_generation|$newer_at"
    newer_flush_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
    external_lsn="$newer_flush_lsn"
    if [ -d /custody-socket ]; then
        create_custody_role
        await_evidence_recording 2 "$original_id" "$original_timeline" "$original_generation" \
            "$restore_lsn" "$recoverable_at" "$newer_flush_lsn" "$newer_at" "$newer_xid"
        test "$(fixture_cursor)" = "$RPO_FIXTURE_EVIDENCE_EPOCH $original_generation 2 $newer_at"
        local renewed_at renewed_xid
        read -r renewed_at renewed_xid <<<"$(write_recovery_marker "$RPO_FIXTURE_RENEWAL_MARKER")"
        [[ "$renewed_xid" =~ ^[0-9]+$ ]]
        test "$renewed_at" -gt "$newer_at"
        test "$(read_recovery_marker "$RPO_FIXTURE_RENEWAL_MARKER")" = "$original_generation|$renewed_at"
        external_lsn=$(sql -c 'SELECT pg_current_wal_flush_lsn()')
        await_evidence_recording 3 "$original_id" "$original_timeline" "$original_generation" \
            "$newer_flush_lsn" "$newer_at" "$external_lsn" "$renewed_at" "$renewed_xid"
        test "$(fixture_cursor)" = "$RPO_FIXTURE_EVIDENCE_EPOCH $original_generation 3 $renewed_at"
    else
        store_fixture_cursor 2 "$newer_at"
    fi
    local external_cursor
    external_cursor=$(fixture_cursor)

    read -r revoked_generation revoked_at link_revision <<<"$(
        sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" \
            -v link="$RPO_FIXTURE_LINK" -v assistant="$RPO_FIXTURE_ASSISTANT" <<'SQL'
WITH revoked_session AS (
    UPDATE auth_sessions SET revoked_at = clock_timestamp()
    WHERE id = :'target'::uuid AND user_id = :'owner'::uuid AND revoked_at IS NULL
    RETURNING revoked_at
), revoked_link AS (
    UPDATE owner_assistant_links SET status = 'REVOKED', revision = revision + 1
    WHERE id = :'link'::uuid AND owner_id = :'owner'::uuid AND assistant_id = :'assistant'::uuid
      AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM revoked_session)
    RETURNING revision
), revoked_authority AS (
    UPDATE rpo_write_authority SET generation = generation + 1, revoked_at = clock_timestamp(),
        evidence_digest = NULL, evidence_deadline_ms = NULL
    WHERE singleton AND EXISTS (SELECT 1 FROM revoked_link)
    RETURNING generation
)
SELECT generation || ' ' ||
       floor(extract(epoch FROM revoked_session.revoked_at) * 1000)::bigint ||
       ' ' || revoked_link.revision
FROM revoked_session CROSS JOIN revoked_link CROSS JOIN revoked_authority;
SQL
    )"
    test "$link_revision" -eq 2
    test "$(link_state "$RPO_FIXTURE_LINK" "$RPO_FIXTURE_ASSISTANT")" = 'REVOKED:2'
    test "$(link_state "$RPO_FIXTURE_CONTROL_LINK" "$RPO_FIXTURE_CONTROL_ASSISTANT")" = 'ACTIVE:1'
    test "$revoked_generation" -eq "$((original_generation + 1))"
    test "$(session_count "$RPO_FIXTURE_TARGET")" = 0
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    local due_ms attempted_ms push_revoked_ms deleted_ms
    if [ -d /migrations ]; then
        test "$(push_state)" = 'cleared|active|active'
        push_revoked_ms=$(server_time)
        test "$(apply_push_device_revocation "$RPO_FIXTURE_OWNER" "$push_revoked_ms")" = apply
        test "$(push_state)" = 'cleared|cleared|active'
        read -r due_ms attempted_ms <<<"$(record_uncertain_reminder)"
        test "$due_ms" -gt "$recoverable_at"
        test "$attempted_ms" -ge "$recoverable_at"
        deleted_ms=$(server_time)
        test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" 1 "$deleted_ms")" = apply
        test "$(appointment_deletion_snapshot)" = '2|PRIVATE|t|t|t|t|1|1|1|1'
    fi
    revocation_segment=$(sql -c 'SELECT pg_walfile_name(pg_current_wal_insert_lsn())')
    test "$revocation_segment" != "$restore_segment"
    pg_switch
    for _ in $(seq 1 45); do
        if [ -s "$archive/$restore_segment" ] && [ -s "$archive/$revocation_segment" ]; then break; fi
        sleep 1
    done
    test -s "$archive/$restore_segment"
    test -s "$archive/$revocation_segment"
    read -r start_lsn start_segment <<<"$(backup_wal_start)"
    segments=$(wal_chain_segments "$start_segment" "$restore_segment")
    marker_dump=$(pg_waldump --path="$archive" --start="$start_lsn" --end="$restore_lsn" --timeline="0x${start_segment:0:8}" --rmgr=XLOG)
    grep -qF 'RESTORE_POINT authority_before_revocation' <<<"$marker_dump"
    records=$(marker_commit_records "$start_lsn" "$restore_lsn" "$original_timeline" "$marker_xid")
    grep -qF 'desc: COMMIT ' <<<"$records"
    records=$(marker_commit_records "$start_lsn" "$restore_lsn" "$original_timeline" "$newer_xid")
    test -z "$records"
    records=$(marker_commit_records "$restore_lsn" "$newer_flush_lsn" "$original_timeline" "$newer_xid")
    grep -qF 'desc: COMMIT ' <<<"$records"
    manifest_hash=$(sha256sum "$backup/backup_manifest" | cut -d' ' -f1)
    wal_hash=$(wal_chain_digest "$archive" "$segments")

    printf 'AUTHORITY_SOURCE %s %s %s %s %s %s %s %s %s %s %s\n' \
        "$(uname -m)" "$original_id" "$original_timeline" "$original_generation" \
        "$restore_lsn" "$restore_segment" "$recoverable_at" "$revoked_generation" \
        "$revoked_at" "$link_revision" "$manifest_hash/$wal_hash"
    printf 'AUTHORITY_MARKER_ORIGIN %s confirmed=1 newer=outside\n' "$newer_at"
    printf 'AUTHORITY_EXTERNAL_CURSOR %s %s\n' "$external_cursor" "$external_lsn"
    if [ -d /migrations ]; then
        sql -v expireMs="$due_ms" <<'SQL' >/dev/null
SELECT pg_sleep_until(to_timestamp(:'expireMs'::numeric / 1000) + interval '1 millisecond');
SQL
        printf 'AUTHORITY_REMINDER_EVENTS %s %s\n' "$due_ms" "$attempted_ms"
        printf 'AUTHORITY_PUSH_EVENT %s\n' "$push_revoked_ms"
        printf 'AUTHORITY_APPOINTMENT_DELETE_EVENT %s\n' "$deleted_ms"
    fi
}

create_custody_role() {
    sql -q -v operatorPassword="$RPO_FIXTURE_CUSTODY_PASSWORD" <<'SQL'
CREATE ROLE rpo_fixture_operator LOGIN NOSUPERUSER PASSWORD :'operatorPassword';
GRANT SELECT ON rpo_write_authority TO rpo_fixture_operator;
GRANT UPDATE (evidence_epoch, evidence_sequence, evidence_recoverable_at_ms,
              evidence_digest, evidence_deadline_ms)
    ON rpo_write_authority TO rpo_fixture_operator;
GRANT EXECUTE ON FUNCTION pg_control_system() TO rpo_fixture_operator;
SQL
}

await_evidence_recording() {
    local sequence="$1" id="$2" timeline_id="$3" original_generation="$4"
    local previous_lsn="$5" previous_at="$6" newer_lsn="$7" newer_at="$8" newer_xid="$9"
    local newer_segment
    local start_lsn start_segment segments records manifest_hash wal_hash
    newer_segment=$(sql -c "SELECT pg_walfile_name('$newer_lsn'::pg_lsn)")
    pg_switch
    for _ in $(seq 1 45); do
        if [ -s "$archive/$newer_segment" ]; then break; fi
        sleep 1
    done
    test -s "$archive/$newer_segment"
    read -r start_lsn start_segment <<<"$(backup_wal_start)"
    segments=$(wal_chain_segments "$start_segment" "$newer_segment")
    read_wal_chain "$archive" "$start_lsn" "$start_segment" "$newer_lsn"
    records=$(marker_commit_records "$previous_lsn" "$newer_lsn" "$timeline_id" "$newer_xid")
    grep -qF 'desc: COMMIT ' <<<"$records"
    manifest_hash=$(sha256sum "$backup/backup_manifest" | cut -d' ' -f1)
    wal_hash=$(wal_chain_digest "$archive" "$segments")

    printf 'AUTHORITY_CUSTODY_READY_%s %s %s %s %s %s %s %s %s %s %s\n' \
        "$sequence" "$id" "$timeline_id" "$original_generation" "$previous_lsn" "$previous_at" \
        "$newer_lsn" "$newer_at" "$(server_time)" "$manifest_hash" "$wal_hash"
    for _ in $(seq 1 120); do
        if [ -e "/work/custody-probe.$sequence.finished" ]; then return; fi
        sleep 1
    done
    return 1
}

reconcile_revocations() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v target="$RPO_FIXTURE_TARGET" \
        -v link="$RPO_FIXTURE_LINK" -v assistant="$RPO_FIXTURE_ASSISTANT" \
        -v revokedAt="$RPO_FIXTURE_REVOKED_AT" -v revision="$1" <<'SQL'
WITH scope AS MATERIALIZED (
    SELECT s.revoked_at, l.status, l.revision
    FROM auth_sessions s
    JOIN owner_assistant_links l ON l.owner_id = s.user_id
    WHERE s.id = :'target'::uuid AND s.user_id = :'owner'::uuid
      AND l.id = :'link'::uuid AND l.assistant_id = :'assistant'::uuid
    FOR UPDATE OF s, l
), decision AS (
    SELECT CASE
      WHEN revoked_at IS NULL AND status = 'ACTIVE' AND revision = :'revision'::integer - 1 THEN 'apply'
      WHEN revoked_at = to_timestamp(:'revokedAt'::numeric / 1000)
        AND status = 'REVOKED' AND revision = :'revision'::integer THEN 'already'
      ELSE 'deny'
    END AS result FROM scope
), reconciled_session AS (
    UPDATE auth_sessions SET revoked_at = to_timestamp(:'revokedAt'::numeric / 1000)
    WHERE id = :'target'::uuid AND user_id = :'owner'::uuid
      AND (SELECT result FROM decision) = 'apply'
    RETURNING id
), reconciled_link AS (
    UPDATE owner_assistant_links SET status = 'REVOKED', revision = :'revision'::integer
    WHERE id = :'link'::uuid AND owner_id = :'owner'::uuid AND assistant_id = :'assistant'::uuid
      AND EXISTS (SELECT 1 FROM reconciled_session)
    RETURNING id
)
SELECT coalesce((SELECT result FROM decision), 'deny') || '|' ||
       (SELECT count(*) FROM reconciled_session) || '|' || (SELECT count(*) FROM reconciled_link);
SQL
}

recover_database() {
    test ! -w /evidence
    test ! -w "$archive/$RPO_FIXTURE_RESTORE_SEGMENT"
    pg_verifybackup "$backup" >/dev/null
    test "$(sha256sum "$backup/backup_manifest" | cut -d' ' -f1)" = "$RPO_FIXTURE_MANIFEST_HASH"
    local start_lsn start_segment segments
    read -r start_lsn start_segment <<<"$(backup_wal_start)"
    segments=$(wal_chain_segments "$start_segment" "$RPO_FIXTURE_RESTORE_SEGMENT")
    verify_wal_chain "$archive" "$RPO_FIXTURE_WAL_HASH" "$segments" "$start_lsn" "$start_segment" "$RPO_FIXTURE_RESTORE_LSN"
    reject_broken_wal_chains "$segments" "$start_lsn" "$start_segment" "$RPO_FIXTURE_RESTORE_LSN" \
        "$RPO_FIXTURE_RESTORE_SEGMENT" "$RPO_FIXTURE_WAL_HASH"
    cp -R "$backup" "$data"
    chmod 700 "$data"
    chmod -R u+rwX "$data"
    touch "$data/recovery.signal"
    cat >>"$data/postgresql.auto.conf" <<EOF
restore_command = 'cp $archive/%f %p'
recovery_target_name = 'authority_before_revocation'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
archive_mode = off
EOF
    if [ -n "${RPO_FIXTURE_SOURCE_PASSWORD:-}" ]; then
        export PGPASSWORD="$RPO_FIXTURE_SOURCE_PASSWORD"
    fi
    start
    export PGDATABASE=agenda_test
    local ready=false
    for _ in $(seq 1 45); do
        if [ "$(sql -c 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" = f ]; then
            ready=true
            break
        fi
        sleep 1
    done
    test "$ready" = true
    grep -qF 'recovery stopping at restore point "authority_before_revocation"' "$log"

    local restored_id restored_timeline restored_generation restored_at
    restored_id=$(system_id)
    restored_timeline=$(timeline)
    restored_generation=$(generation)
    restored_at=$(server_time)
    test "$restored_id" = "$RPO_FIXTURE_SYSTEM_ID"
    test "$restored_timeline" != "$RPO_FIXTURE_SOURCE_TIMELINE"
    test "$RPO_FIXTURE_REVOKED_GENERATION" -eq "$((restored_generation + 1))"

    local recovered_marker
    recovered_marker=$(read_recovery_marker "$RPO_FIXTURE_RECOVERY_MARKER")
    test "$recovered_marker" = "$restored_generation|$RPO_FIXTURE_RECOVERABLE_AT"
    test -z "$(read_recovery_marker "$RPO_FIXTURE_NEWER_MARKER")"
    test -z "$(read_recovery_marker "$RPO_FIXTURE_RENEWAL_MARKER")"
    printf 'AUTHORITY_MARKER_RECOVERED %s confirmed=1 newer=unavailable\n' "${recovered_marker#*|}"
    printf 'AUTHORITY_RESTORED_CURSOR %s\n' "$(fixture_cursor)"

    test "$(session_count "$RPO_FIXTURE_TARGET")" = 1
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    if [ "$mode" = recover-routes ]; then
        test "$(push_state)" = 'active|active|active'
    fi
    test "$(link_state "$RPO_FIXTURE_LINK" "$RPO_FIXTURE_ASSISTANT")" = 'ACTIVE:1'
    test "$(link_state "$RPO_FIXTURE_CONTROL_LINK" "$RPO_FIXTURE_CONTROL_ASSISTANT")" = 'ACTIVE:1'
    test "$(reconcile_revocations "$((RPO_FIXTURE_REVOKED_LINK_REVISION + 1))")" = 'deny|0|0'
    test "$(session_count "$RPO_FIXTURE_TARGET")" = 1
    test "$(link_state "$RPO_FIXTURE_LINK" "$RPO_FIXTURE_ASSISTANT")" = 'ACTIVE:1'
    test "$(reconcile_revocations "$RPO_FIXTURE_REVOKED_LINK_REVISION")" = 'apply|1|1'
    test "$(reconcile_revocations "$RPO_FIXTURE_REVOKED_LINK_REVISION")" = 'already|0|0'
    test "$(session_count "$RPO_FIXTURE_TARGET")" = 0
    test "$(session_count "$RPO_FIXTURE_CONTROL")" = 1
    test "$(link_state "$RPO_FIXTURE_LINK" "$RPO_FIXTURE_ASSISTANT")" = 'REVOKED:2'
    test "$(link_state "$RPO_FIXTURE_CONTROL_LINK" "$RPO_FIXTURE_CONTROL_ASSISTANT")" = 'ACTIVE:1'
    test "$(generation)" = "$restored_generation"

    printf 'AUTHORITY_PITR %s %s %s %s %s\n' \
        "$(uname -m)" "$restored_id" "$restored_timeline" "$restored_generation" "$restored_at"
    printf 'AUTHORITY_SESSION_RECONCILED target=revoked unchanged=active replay=0\n'
    printf 'AUTHORITY_LINK_RECONCILED target=revoked:2 unchanged=active:1 mismatch=denied replay=0\n'
}

reminder_snapshot() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v appointment="$RPO_FIXTURE_APPOINTMENT" \
        -v expired="$RPO_FIXTURE_EXPIRED_REMINDER" -v uncertain="$RPO_FIXTURE_UNCERTAIN_REMINDER" \
        -v future="$RPO_FIXTURE_FUTURE_REMINDER" -v restoredMs="$1" <<'SQL'
SELECT string_agg(
    (r.cancelled_at IS NOT NULL)::integer::text || (o.cancelled_at IS NOT NULL)::integer::text ||
    (o.delivery_attempted_at IS NOT NULL)::integer::text || (o.dispatched_at IS NOT NULL)::integer::text ||
    (r.cancelled_at IS NULL AND r.processed_at IS NULL AND o.cancelled_at IS NULL
       AND o.delivery_attempted_at IS NULL AND o.dispatched_at IS NULL
       AND r.due_at > to_timestamp(:'restoredMs'::numeric / 1000))::integer::text,
    '|' ORDER BY CASE r.id WHEN :'expired'::uuid THEN 1 WHEN :'uncertain'::uuid THEN 2 ELSE 3 END
)
FROM scheduled_reminders r JOIN reminder_outbox o ON o.reminder_id = r.id
WHERE r.owner_id = :'owner'::uuid AND r.appointment_id = :'appointment'::uuid
  AND r.id IN (:'expired'::uuid, :'uncertain'::uuid, :'future'::uuid);
SQL
}

apply_reminder_reconciliation() {
    sql -v owner="$RPO_FIXTURE_OWNER" -v appointment="$RPO_FIXTURE_APPOINTMENT" \
        -v expired="$RPO_FIXTURE_EXPIRED_REMINDER" -v uncertain="$RPO_FIXTURE_UNCERTAIN_REMINDER" \
        -v expiredDueMs="$1" -v attemptedMs="$RPO_FIXTURE_REMINDER_ATTEMPTED_MS" \
        -v restoredMs="$2" -f /reconcile-reminders.sql
}

reconcile_reminders() {
    local restored_ms
    restored_ms=$(server_time)
    test "$(reminder_snapshot "$restored_ms")" = '00000|00001|00001'
    test "$(apply_reminder_reconciliation "$((RPO_FIXTURE_EXPIRED_DUE_MS + 1))" "$restored_ms")" = 'false|0|0'
    test "$(reminder_snapshot "$restored_ms")" = '00000|00001|00001'
    test "$(apply_reminder_reconciliation "$RPO_FIXTURE_EXPIRED_DUE_MS" "$restored_ms")" = 'true|1|2'
    test "$(reminder_snapshot "$restored_ms")" = '11000|00100|00001'
    test "$(apply_reminder_reconciliation "$RPO_FIXTURE_EXPIRED_DUE_MS" "$restored_ms")" = 'true|0|0'
    printf 'AUTHORITY_REMINDERS_RECONCILED expired=cancelled uncertain=attempted future=eligible replay=0\n'
}

reconcile_push_devices() {
    test "$(push_state)" = 'cleared|active|active'
    test "$(apply_push_device_revocation "$RPO_FIXTURE_CONTROL_ASSISTANT" "$RPO_FIXTURE_PUSH_REVOKED_MS")" = deny
    test "$(push_state)" = 'cleared|active|active'
    test "$(apply_push_device_revocation "$RPO_FIXTURE_OWNER" "$RPO_FIXTURE_PUSH_REVOKED_MS")" = apply
    test "$(push_state)" = 'cleared|cleared|active'
    test "$(apply_push_device_revocation "$RPO_FIXTURE_OWNER" "$RPO_FIXTURE_PUSH_REVOKED_MS")" = already
    printf 'AUTHORITY_PUSH_RECONCILED session=cleared explicit=cleared control=active mismatch=denied replay=0\n'
}

apply_appointment_deletion() {
    sql -v owner="$1" -v baseVersion="$2" -v deletedMs="$3" \
        -v appointment="$RPO_FIXTURE_DELETED_APPOINTMENT" -v audit="$RPO_FIXTURE_DELETION_AUDIT" \
        -v assignment="$RPO_FIXTURE_DELETED_ASSIGNMENT" -v assignmentAudit="$RPO_FIXTURE_DELETION_ASSIGNMENT_AUDIT" \
        -v reminder="${4:-$RPO_FIXTURE_DELETED_REMINDER}" \
        -v request="$RPO_FIXTURE_DELETION_REQUEST" -v requestDigest="$RPO_FIXTURE_DELETION_DIGEST" \
        -f /reconcile-appointment.sql
}

appointment_deletion_snapshot() {
    sql -v appointment="$RPO_FIXTURE_DELETED_APPOINTMENT" \
        -v assignment="$RPO_FIXTURE_DELETED_ASSIGNMENT" -v reminder="$RPO_FIXTURE_DELETED_REMINDER" <<'SQL'
SELECT a.version, a.visibility, a.deleted_at IS NOT NULL, x.removed_at IS NOT NULL,
       r.cancelled_at IS NOT NULL, o.cancelled_at IS NOT NULL,
       (SELECT count(*) FROM timed_appointment_audit WHERE appointment_id = a.id AND operation = 'DELETE'),
       (SELECT count(*) FROM appointment_assignment_audit WHERE assignment_id = x.id AND operation = 'REMOVE_ON_DELETE'),
       (SELECT count(*) FROM timed_appointment_mutation_receipts WHERE appointment_id = a.id AND operation = 'DELETE'),
       (SELECT count(*) FROM timed_appointment_revisions WHERE appointment_id = a.id AND operation = 'DELETE')
FROM timed_appointments a JOIN appointment_assignments x ON x.appointment_id = a.id AND x.owner_id = a.owner_id
JOIN scheduled_reminders r ON r.appointment_id = a.id AND r.owner_id = a.owner_id
JOIN reminder_outbox o ON o.reminder_id = r.id
WHERE a.id = :'appointment'::uuid AND x.id = :'assignment'::uuid AND r.id = :'reminder'::uuid;
SQL
}

reconcile_appointment_deletion() {
    local initial='1|SHARED|f|f|f|f|0|0|0|0' deleted='2|PRIVATE|t|t|t|t|1|1|1|1'
    local at="$RPO_FIXTURE_DELETED_AT"
    local version="$RPO_FIXTURE_DELETION_BASE_VERSION"
    test "$(appointment_deletion_snapshot)" = "$initial"
    test "$(apply_appointment_deletion "$RPO_FIXTURE_CONTROL_ASSISTANT" "$version" "$at")" = deny
    test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" "$((version + 1))" "$at")" = deny
    test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" "$version" "$at" "$RPO_FIXTURE_FUTURE_REMINDER")" = deny
    test "$(appointment_deletion_snapshot)" = "$initial"
    test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" "$version" "$at")" = apply
    test "$(appointment_deletion_snapshot)" = "$deleted"
    test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" "$version" "$((at + 1))")" = deny
    test "$(apply_appointment_deletion "$RPO_FIXTURE_OWNER" "$version" "$at")" = already
    test "$(appointment_deletion_snapshot)" = "$deleted"
    printf 'AUTHORITY_APPOINTMENT_DELETION_RECONCILED version=2 assignment=removed reminder=cancelled mismatch=denied replay=0\n'
}

serve_reconciled_database() {
    sql -v fixturePassword="$RPO_FIXTURE_ROUTE_PASSWORD" <<'SQL' >/dev/null
ALTER ROLE postgres PASSWORD :'fixturePassword';
SQL
    pg_ctl -D "$data" -m fast -w stop >/dev/null
    printf '%s\n' 'local agenda_test postgres scram-sha-256' > "$data/pg_hba.conf"
    pg_ctl -D "$data" -l "$log" -o "-c listen_addresses='' -k /route-socket -p $PGPORT" -t 40 -w start >/dev/null
    printf 'AUTHORITY_ROUTE_SOCKET_READY\n'
    for _ in $(seq 1 180); do
        if [ -e /work/route-probe.finished ]; then return; fi
        sleep 1
    done
    return 1
}

case "$mode" in
    source) create_source ;;
    recover) recover_database ;;
    recover-routes)
        recover_database
        reconcile_reminders
        reconcile_push_devices
        reconcile_appointment_deletion
        recovered_appointment_xid=$(confirmed_appointment_xid)
        [[ "$recovered_appointment_xid" =~ ^[0-9]+$ ]]
        printf 'AUTHORITY_APPOINTMENT_RECOVERED xid=%s appointment=1 request=1 audit=1 revision=1 assignments=2\n' \
            "$recovered_appointment_xid"
        serve_reconciled_database
        ;;
    *) exit 2 ;;
esac
