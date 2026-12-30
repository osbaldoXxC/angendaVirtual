#!/usr/bin/env bash
set -euo pipefail
umask 022

previous=$1
sequence=$2
[[ "$previous" =~ ^[1-9][0-9]{0,8}$ && "$sequence" =~ ^[1-9][0-9]{0,8}$ ]]
test "$sequence" -eq "$((previous + 1))"
cd /journal

exec 9>>.publisher.lock
flock -x 9

head=publication.json
old=$(readlink -- "$head" || true)
if ! {
    if [ "$previous" -eq 1 ]; then
        [ ! -e "$head" ] && [ ! -L "$head" ]
    else
        [ "$old" = "publication-$previous.json" ] && [ -f "$old" ]
    fi
}; then
    printf 'RPO_CUSTODY_PREDECESSOR_CHANGED sequence=%s\n' "$previous" >&2
    exit 1
fi

next="publication-$sequence.json"
staging=$(mktemp .publication.XXXXXXXX)
trap 'rm -f -- "$staging" "$staging.head"' EXIT
cat >"$staging"
chmod 444 "$staging"
sync -f "$staging"
if [ -e "$next" ]; then
    test ! -L "$next"
    cmp -s -- "$staging" "$next"
else
    ln -- "$staging" "$next"
fi
sync -f .
ln -s -- "$next" "$staging.head"
mv -T -- "$staging.head" "$head"
sync -f .
