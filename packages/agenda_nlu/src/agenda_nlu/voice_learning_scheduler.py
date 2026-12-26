"""Local-only synthetic training scheduler. Never publishes or activates models.

The snapshot is an aggregate laboratory input. The temporary candidate is
removed after evaluation: no shared writer lock or runtime integration exists.
"""
import argparse
import json
import os
import re
from pathlib import Path
import tempfile
import time

from .voice_learning import FAMILIES, evaluate


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate key")
        result[key] = value
    return result


def _read_json(path):
    raw = Path(path).read_bytes()
    if len(raw) > 4096:
        raise ValueError("Input too long")
    return json.loads(raw, object_pairs_hook=_unique)


def _validate_snapshot(value):
    if type(value) is not dict or set(value) != {"version", "expiresAt", "categories"}:
        raise ValueError("Invalid aggregate snapshot")
    if not isinstance(value["version"], str) or not re.fullmatch(r"[0-9a-f]{64}", value["version"]):
        raise ValueError("Invalid aggregate version")
    if (type(value["expiresAt"]) is not int or value["expiresAt"] <= int(time.time() * 1000)
            or value["expiresAt"] > 2**53 - 1):
        raise ValueError("Invalid or expired aggregate snapshot")
    counts = value["categories"]
    if (type(counts) is not dict or set(counts) != set(FAMILIES)
            or any(type(n) is not int or not 0 <= n <= 100 for n in counts.values())):
        raise ValueError("Invalid category counts")
    return value


def read_snapshot(path):
    return _validate_snapshot(_read_json(path))


def _checkpoint(path):
    if not path.exists():
        return None
    state = _read_json(path)
    if type(state) is not dict or set(state) != {"schema", "version", "categories"} or state["schema"] != 1:
        raise ValueError("Invalid checkpoint")
    # Reuse schema validation but do not require an unexpired historical snapshot.
    historic = {"version": state["version"], "categories": state["categories"],
                "expiresAt": 2**53 - 1}
    return _validate_snapshot(historic)


def _write_checkpoint(path, snapshot):
    path.parent.mkdir(parents=True, exist_ok=True)
    name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         prefix=".learning-", delete=False) as f:
            name = f.name
            json.dump({"schema": 1, "version": snapshot["version"], "categories": snapshot["categories"]},
                      f, sort_keys=True, allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        if name and os.path.exists(name):
            os.unlink(name)


def run_once(snapshot_path, checkpoint_path, *, threshold, force=False, trainer=evaluate):
    """Evaluate if enough new aggregate signals exist; never export candidates."""
    if type(threshold) is not int or not 1 <= threshold <= 700 or type(force) is not bool:
        raise ValueError("Invalid scheduling configuration")
    source, checkpoint = Path(snapshot_path), Path(checkpoint_path)
    if source.resolve() == checkpoint.resolve():
        raise ValueError("Snapshot and checkpoint must be distinct")
    before = read_snapshot(source)
    previous = _checkpoint(checkpoint)
    counts = before["categories"]
    if not sum(counts.values()):
        return "insufficient"
    if previous:
        if previous["version"] == before["version"] and previous["categories"] != counts:
            return "invalidated"
        if any(counts[k] < previous["categories"][k] for k in FAMILIES):
            # A changed aggregate cannot prove which prior signals were removed.
            return "invalidated"
        delta = sum(counts[k] - previous["categories"][k] for k in FAMILIES)
    else:
        delta = sum(counts.values())
    if not force and delta < threshold:
        return "insufficient"
    with tempfile.TemporaryDirectory(prefix="ari-learning-lab-") as tmp:
        report = trainer(counts.copy(), Path(tmp))
        # Do not consume or expose a candidate even when synthetic evaluation succeeds.
        if (not isinstance(report, dict) or report.get("active") is not False
                or not isinstance(report.get("promotion"), dict)
                or report["promotion"].get("eligible") is not False):
            return "rejected"
        if read_snapshot(source) != before:
            return "invalidated"
        _write_checkpoint(checkpoint, before)
    return "evaluated_discarded"


def main(argv=None):
    parser = argparse.ArgumentParser(description="Isolated synthetic evaluation only")
    parser.add_argument("--synthetic-fixture", required=True, type=Path, dest="snapshot")
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--threshold", required=True, type=int)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--force", action="store_true", help="force one laboratory test")
    parser.add_argument("--polls", type=int, default=1)
    parser.add_argument("--interval", type=float, default=5.0)
    args = parser.parse_args(argv)
    if (args.force and not args.once) or not 1 <= args.polls <= 100 or not .1 <= args.interval <= 60:
        parser.error("Invalid bounded polling configuration")
    for index in range(1 if args.once else args.polls):
        try:
            status = run_once(args.snapshot, args.checkpoint, threshold=args.threshold, force=args.force)
        except (OSError, ValueError, TypeError, RuntimeError, ImportError):
            status = "unavailable"
        print(json.dumps({"status": status}))
        if index + 1 < args.polls and not args.once:
            time.sleep(args.interval)


if __name__ == "__main__":
    main()
