"""Local owner approval for one exact set of annotations, separate from draft downloads."""
import argparse
from datetime import datetime
import hmac
import json
import os
from pathlib import Path
import secrets
import tempfile

from .pilot import _object, candidates, digest, read_review
from .pilot_cli import guide_version, render
from .semantic_catalog import load_catalog

OWNER = "titular"
PURPOSE = "agenda-nlu-owner-release-v1"


def local_directory():
    return Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local" / "share")) / "AgendaVirtual" / "ML"


def owner_key(*, create=False):
    """Private local capability. Never commit this file or the personalized HTML."""
    path = local_directory() / "owner.key"
    if create and not path.exists():
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open("xb") as stream:
            stream.write(secrets.token_bytes(32))
        if os.name != "nt":
            path.chmod(0o600)
    key = path.read_bytes()
    if len(key) != 32:
        raise ValueError("Invalid owner key")
    return key


def owner_form(rows, catalog, key):
    if len(key) != 32:
        raise ValueError("Invalid owner key")
    return render(rows, catalog).replace('data-owner-key=""', f'data-owner-key="{key.hex()}"', 1)


def verify_approval(path, rows, catalog, key):
    """Authenticate bytes before parsing review content. No training or side effects."""
    if len(key) != 32 or path.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("Invalid release input")
    envelope = json.loads(path.read_text("utf-8"), object_pairs_hook=_object)
    if set(envelope) != {"payload", "signature"} or not isinstance(envelope["payload"], str):
        raise ValueError("Expected signed owner release")
    encoded = envelope["payload"].encode("utf-8")
    signature = hmac.digest(key, encoded, "sha256").hex()
    if not isinstance(envelope["signature"], str) or not hmac.compare_digest(signature, envelope["signature"]):
        raise ValueError("Invalid owner signature")
    body = json.loads(encoded, object_pairs_hook=_object)
    if (set(body) != {"purpose", "approved_at", "review"} or body["purpose"] != PURPOSE
            or not isinstance(body["review"], str)):
        raise ValueError("Invalid approval scope")
    approved = datetime.fromisoformat(body["approved_at"])
    if approved.utcoffset() is None:
        raise ValueError("Owner approval requires a timezone")
    with tempfile.TemporaryDirectory() as temp:
        review = Path(temp) / "review.jsonl"
        review.write_bytes(body["review"].encode())
        records, metadata = read_review(review, rows, catalog, guide_version(catalog))
    if any(item.review.reviewer_id != OWNER or item.recorded_at > approved for item in records.values()):
        raise ValueError("Unexpected reviewer or approval date")
    return digest(body["review"].encode()), (records, metadata)


def load_approved_batches(paths, batches, catalog, key):
    """Combine verified, disjoint releases without copying approval to unreviewed rows."""
    if not paths or len(paths) != len(batches):
        raise ValueError("Each candidate batch needs its own approval")
    records, metadata, versions = {}, {}, []
    for path, rows in zip(paths, batches, strict=True):
        if not rows or records.keys() & rows.keys():
            raise ValueError("Empty or duplicate release batch")
        fingerprint, (items, labels) = verify_approval(path, rows, catalog, key)
        versions.append(fingerprint)
        records.update(items)
        metadata.update(labels)
    return tuple(versions), (records, metadata)


def inspect_inbox(directory, rows, catalog, key):
    """Return identifiers only. Do not implicitly choose among conflicting releases."""
    verified, invalid = {}, []
    for path in sorted(directory.glob("Agenda-ML-aprobacion*.json")):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            fingerprint, _ = verify_approval(path, rows, catalog, key)
        except (OSError, TypeError, ValueError, AttributeError, KeyError, OverflowError):
            invalid.append(path.name)
            continue
        verified[fingerprint] = path.name
    status = "waiting" if not verified else "verified" if len(verified) == 1 else "conflict"
    return {"status": status, "releases": verified, "invalid": invalid, "examples": len(rows)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["form", "verify", "inbox"])
    parser.add_argument("path", type=Path)
    parser.add_argument("--batch", type=Path, action="append", default=[])
    parser.add_argument("--new-only", action="store_true", help="Use only the latest appended batch")
    args = parser.parse_args()
    rows, catalog = candidates(*args.batch), load_catalog()
    if args.new_only:
        if not args.batch:
            parser.error("--new-only requires at least one --batch file")
        known = candidates(*args.batch[:-1])
        rows = {k: v for k, v in rows.items() if k not in known}
    if args.action == "form":
        if args.path.suffix.lower() != ".html":
            parser.error("Use a private HTML file outside Git")
        if any((parent / ".git").exists() for parent in args.path.resolve().parents):
            raise ValueError("Choose a private folder outside any repository")
        html = owner_form(rows, catalog, owner_key(create=True))
        with args.path.open("x", encoding="utf-8") as output:
            output.write(html)
        if os.name != "nt":
            args.path.chmod(0o600)
    elif args.action == "verify":
        fingerprint, _ = verify_approval(args.path, rows, catalog, owner_key())
        print(json.dumps({"status": "verified", "fingerprint": fingerprint, "examples": len(rows)}))
    else:
        print(json.dumps(inspect_inbox(args.path, rows, catalog, owner_key())))


if __name__ == "__main__":
    main()
