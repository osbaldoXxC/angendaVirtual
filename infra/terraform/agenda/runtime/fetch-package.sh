#!/usr/bin/env bash
# Download one package as the authorized staging host. No upload or image load.
set -euo pipefail
if (( $# != 8 )); then
    echo "usage: $0 BUCKET OWNER_ACCOUNT MANIFEST_SHA256 DEST MANIFEST_VERSION BACKEND_VERSION POSTGRES_VERSION PROXY_VERSION" >&2
    exit 2
fi
bucket=$1
owner=$2
digest=$3
destination=$4
shift 4
[[ "$bucket" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ && "$owner" =~ ^[0-9]{12}$ && "$digest" =~ ^[a-f0-9]{64}$ ]] || {
    echo "Invalid bucket, owner or manifest hash" >&2
    exit 2
}
[[ "$destination" = /* && "$destination" != */ && ! -e "$destination" && ! -L "$destination" ]] || {
    echo "Use a new absolute package directory" >&2
    exit 2
}
for version in "$@"; do
    [[ -n "$version" && "$version" != null && "${#version}" -le 1024 && "$version" != *[[:space:]]* ]] || {
        echo "All four S3 version IDs must be explicit" >&2
        exit 2
    }
done
files=(manifest.json backend.tar postgres.tar proxy.tar)
versions=("$@")
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
umask 077
pending=$(mktemp -d -- "$destination.pending.XXXXXXXX")
clean_pending() {
    for file in "${files[@]}"; do
        rm -f -- "$pending/$file"
    done
    if [[ -d "$pending" ]]; then
        rmdir -- "$pending"
    fi
}
trap clean_pending EXIT
for i in "${!files[@]}"; do
    file="${files[$i]}"
    aws --region us-east-1 --no-cli-pager s3api get-object \
        --expected-bucket-owner "$owner" --bucket "$bucket" \
        --key "packages/$digest/$file" --version-id="${versions[$i]}" \
        "$pending/$file" >/dev/null
done
python3 -B "$here/verify-package.py" "$pending" --expect-sha256 "$digest"
mv -T --no-clobber -- "$pending" "$destination"
[[ ! -e "$pending" && -d "$destination" ]] || {
    echo "Package destination changed during download" >&2
    exit 1
}
printf 'T029_PACKAGE_FETCH_PASS directory=%s\n' "$destination"
