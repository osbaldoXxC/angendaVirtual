#!/usr/bin/env python3
"""Create or verify byte-exact SHA-256 manifests for explicitly named splits."""

import argparse
import hashlib
import json
import os
import re
import stat
import sys
from pathlib import Path


SPLIT_NAME = re.compile(r"[a-z][a-z0-9_-]{0,31}\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def reject_constant(_value):
    raise ValueError("invalid JSON constant")


def file_digest(path, expected):
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as source:
        before = os.fstat(source.fileno())
        if (
            not stat.S_ISREG(before.st_mode)
            or (before.st_dev, before.st_ino) != (expected.st_dev, expected.st_ino)
            or (before.st_size, before.st_mtime_ns)
            != (expected.st_size, expected.st_mtime_ns)
        ):
            raise ValueError("invalid split file")
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
            size += len(chunk)
        after = os.fstat(source.fileno())
        current = path.stat()
        if (
            (before.st_dev, before.st_ino) != (after.st_dev, after.st_ino)
            or (after.st_dev, after.st_ino) != (current.st_dev, current.st_ino)
            or (before.st_size, before.st_mtime_ns, before.st_ctime_ns)
            != (after.st_size, after.st_mtime_ns, after.st_ctime_ns)
            or (after.st_size, after.st_mtime_ns)
            != (current.st_size, current.st_mtime_ns)
            or size != after.st_size
        ):
            raise ValueError("split file changed during hashing")
    return {"sha256": digest.hexdigest(), "bytes": size}


def parse_splits(items):
    splits = {}
    paths = set()
    for name, filename in items:
        if not SPLIT_NAME.fullmatch(name) or name in splits:
            raise ValueError("invalid or repeated split name")
        path = Path(filename)
        resolved = path.resolve(strict=True)
        expected = resolved.stat()
        if not stat.S_ISREG(expected.st_mode) or resolved in paths:
            raise ValueError("invalid or repeated split file")
        paths.add(resolved)
        splits[name] = file_digest(path, expected)
    digests = [entry["sha256"] for entry in splits.values()]
    if len(digests) != len(set(digests)):
        raise ValueError("identical split contents")
    return dict(sorted(splits.items()))


def validate_manifest(data):
    if not isinstance(data, dict) or set(data) != {"version", "splits"}:
        raise ValueError("invalid manifest")
    if type(data["version"]) is not int or data["version"] != 1:
        raise ValueError("invalid manifest version")
    splits = data["splits"]
    if not isinstance(splits, dict) or not splits:
        raise ValueError("invalid manifest splits")
    digests = set()
    for name, entry in splits.items():
        if not SPLIT_NAME.fullmatch(name) or not isinstance(entry, dict):
            raise ValueError("invalid manifest split")
        if set(entry) != {"sha256", "bytes"}:
            raise ValueError("invalid manifest entry")
        digest = entry["sha256"]
        size = entry["bytes"]
        if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            raise ValueError("invalid manifest digest")
        if type(size) is not int or size < 0 or digest in digests:
            raise ValueError("invalid manifest size or repeated digest")
        digests.add(digest)
    return splits


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("create", "verify"))
    parser.add_argument(
        "--split", nargs=2, action="append", required=True, metavar=("NAME", "FILE")
    )
    parser.add_argument("--manifest", help="existing manifest to verify")
    args = parser.parse_args(argv)
    if (args.mode == "verify") != (args.manifest is not None):
        parser.error("--manifest is required only for verify")
    try:
        actual = parse_splits(args.split)
        if args.mode == "create":
            print(
                json.dumps({"version": 1, "splits": actual}, ensure_ascii=True, indent=2)
            )
            return 0
        with Path(args.manifest).open("r", encoding="utf-8") as source:
            manifest = json.load(
                source, object_pairs_hook=unique_object, parse_constant=reject_constant
            )
            expected = validate_manifest(manifest)
        if actual != expected:
            raise ValueError("manifest mismatch")
    except (OSError, UnicodeError, ValueError, RecursionError):
        print("Could not create or verify split hashes.", file=sys.stderr)
        return 1
    print("Split hashes verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
