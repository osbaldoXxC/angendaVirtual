#!/bin/bash
# Synthetic fixture only. Publish a separate subtree for the read-only consumer.
set -euo pipefail
out=/evidence/compressed
mkdir -m 2750 "$out"
read -r target _ < /evidence/receipt
[[ "$target" =~ ^[0-9A-F]{24}$ ]]
tar -C /evidence/base -cf - . | gzip -n -6 > "$out/base.tar.gz"
# Restrict the fixture to completed WAL up to the named recovery point.
for file in /evidence/wal/*; do
    name=$(basename "$file")
    [[ "$name" =~ ^[0-9A-F]{24}$ && ! "$name" > "$target" ]] || continue
    gzip -n -6 -c "$file" > "$out/$name.gz"
done
test -s "$out/$target.gz"
cp /evidence/receipt "$out/receipt"
chmod g+r "$out"/*
printf 'CUSTODY_COMPRESSED base_bytes=%s target_wal_bytes=%s\n' "$(stat -c %s "$out/base.tar.gz")" "$(stat -c %s "$out/$target.gz")"
