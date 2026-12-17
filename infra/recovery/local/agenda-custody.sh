#!/usr/bin/env bash
# Disposable verifier. It sees only the read-only staging volume and its own vault.
set -euo pipefail
umask 077
cd /vault
# Force the specified contender to wait for the same real file lock.
if [[ "$1" == race ]]; then
    order="$2"; shift 2
    cat >/tmp/decision-input
    if [[ "$order" == before ]]; then
        LEAD=1 bash "$0" revoke >/tmp/revocation &
    else
        LEAD=1 bash "$0" decide "$@" </tmp/decision-input >/tmp/result &
    fi
    leader=$!
    for _ in {1..600}; do test -e /tmp/locked && break; sleep .05; done
    test -e /tmp/locked
    if [[ "$order" == before ]]; then
        SECOND=1 bash "$0" decide "$@" </tmp/decision-input >/tmp/result
    else
        SECOND=1 bash "$0" revoke >/tmp/revocation
    fi
    wait "$leader"
    grep -qx revoked /tmp/revocation
    cat /tmp/result
    exit 0
fi
exec 9>lock
if [[ -n "${SECOND:-}" ]]; then
    if flock -n 9; then exit 1; fi
    touch /tmp/contended
fi
flock -w 60 9
if [[ -n "${LEAD:-}" ]]; then
    touch /tmp/locked
    for _ in {1..600}; do test -e /tmp/contended && break; sleep .05; done
    test -e /tmp/contended
fi
sign() {
    openssl pkeyutl -sign -rawin -inkey custody.pem -in "$1" |
        openssl base64 -A | tr '+/' '-_' | tr -d '='
}
digest() { sha256sum "$1" | cut -d' ' -f1; }
verify_chain() {
    pg_verifybackup base >/dev/null
    local start
    start=$(awk '/^START WAL LOCATION:/{print $4}' base/backup_label)
    pg_waldump --path=wal --start="$start" --end="$1" --quiet
    if [ "$#" -eq 3 ]; then
        local records
        records=$(pg_waldump --path=wal --start="$start" --end="$1" --rmgr=Transaction --xid="$2")
        grep -qF "desc: PREPARE gid $3:" <<<"$records"
        if grep -Eq 'desc: (COMMIT|ABORT)' <<<"$records"; then exit 1; fi
    fi
}
verify_files() {
    sha256sum -c --quiet "$1"
    test "$(digest base/backup_manifest)" = "$(cat manifest)"
}
case "$1" in
    init)
        test ! -e custody.pem
        openssl genpkey -algorithm ED25519 -out custody.pem
        cat >operator.pub
        mkdir wal decisions
        cp -a /staging/base base
        digest base/backup_manifest >manifest
        printf '%s\n' "$2" "$3" "$4" "$5" >identity
        sync -f .
        openssl pkey -in custody.pem -pubout
        ;;
    archive)
        if test -e chain; then verify_files chain; fi
        for file in /staging/wal/*; do
            name=$(basename "$file")
            [[ "$name" =~ ^[0-9A-F]{24}$ ]] || continue
            if test -e "wal/$name"; then cmp "$file" "wal/$name"; else cp "$file" "wal/$name"; fi
        done
        sync -f wal
        shift
        verify_chain "$@"
        sha256sum base/backup_manifest wal/* >chain.next
        mv chain.next chain
        sync -f .
        verify_files chain
        printf '%s %s\n' "$(cat manifest)" "$(digest chain)"
        ;;
    anchor)
        test ! -e anchor
        cat >anchor
        sync -f .
        sign anchor
        ;;
    revoke)
        test ! -e revoked
        cp identity revoked
        sync -f .
        echo revoked
        ;;
    decide)
        test ! -e revoked || { echo revoked; exit 0; }
        test -s anchor
        temp=$(mktemp -d ./pending.XXXXXXXX)
        cat >"$temp/message"
        printf '%s' "$2" >"$temp/signature"
        printf '%s==' "$2" | tr '_-' '/+' | openssl base64 -d -A >"$temp/raw"
        openssl pkeyutl -verify -rawin -inkey operator.pub -pubin -in "$temp/message" -sigfile "$temp/raw" >/dev/null
        mapfile -t row <"$temp/message"
        test "${#row[@]}" = 12
        test "${row[0]}" = agenda-rpo-local-prepared-v2
        test "${row[1]}" = pending
        cmp identity <(printf '%s\n' "${row[2]}" "${row[3]}" "${row[4]}" "${row[10]}")
        test "${row[7]}" = commit
        gid="${row[8]}"
        [[ "$gid" =~ ^agenda-[0-9a-f-]{36}$ ]]
        test ! -e "decisions/$gid"
        verify_files chain
        test "$(digest chain)" = "${row[6]}"
        verify_chain "${row[5]}" "${row[9]}" "$gid"
        cp chain "$temp/chain"
        sync -f "$temp"
        now=$(date -u +%s%3N)
        test "$now" -lt "${row[11]}"
        test "$3" -le "$now"
        hash=$(cat "$temp/message" "$temp/signature" | sha256sum | cut -d' ' -f1)
        printf '%s\n' agenda-rpo-local-write-custody-v1 "$hash" "$3" "$now" >"$temp/receipt"
        sign "$temp/receipt" >"$temp/ack"
        sync -f "$temp"
        test "$(date -u +%s%3N)" -lt "${row[11]}"
        mv -T "$temp" "decisions/$gid"
        sync -f decisions
        printf '%s\n' "$gid" >>index
        sync -f index
        sign index >index.sig
        sync -f index.sig
        ;;
    index)
        cmp identity revoked
        cmp <(sort index) <(find decisions -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)
        base64 -w0 index; echo
        cat index.sig
        ;;
    abort)
        cmp identity revoked
        [[ "$2" =~ ^agenda-[0-9a-f-]{36}$ && "$3" =~ ^[0-9]+$ ]]
        test ! -e "decisions/$2"
        (set -C; { echo agenda-abort-v1; cat identity; printf '%s\n' "$2" "$3"; } >"abort-$2")
        sync -f .
        sign "abort-$2"
        ;;
    export)
        gid="$2"
        [[ "$gid" =~ ^agenda-[0-9a-f-]{36}$ ]]
        test "$(tail -1 index)" = "$gid"
        verify_files "decisions/$gid/chain"
        cp -a base /export/base
        mkdir /export/wal
        cp "decisions/$gid/chain" /export/chain
        while read -r hash file; do
            [[ "$file" =~ ^wal/[0-9A-F]{24}$ ]] || continue
            cp "$file" "/export/$file"
        done </export/chain
        chown -R postgres:postgres /export/wal
        chmod 750 /export/wal
        sync -f /export
        ;;
    read)
        gid="$2"
        [[ "$gid" =~ ^agenda-[0-9a-f-]{36}$ ]]
        dir="decisions/$gid"
        verify_files "$dir/chain"
        test "$(digest "$dir/chain")" = "$(sed -n '7p' "$dir/message")"
        for field in message signature receipt ack; do base64 -w0 "$dir/$field"; echo; done
        ;;
    *) exit 2 ;;
esac
