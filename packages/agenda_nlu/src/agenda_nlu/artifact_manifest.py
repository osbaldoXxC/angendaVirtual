"""Local integrity validation and retention planning for candidate releases."""

from collections.abc import Mapping, Sequence
from hashlib import sha256
import json
import re


_FILES = frozenset({"model", "tokenizer", "labels", "configuration"})
_DIGEST = re.compile(r"[0-9a-f]{64}")
_RELEASE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")


def _valid_release(value: object) -> bool:
    return isinstance(value, str) and bool(_RELEASE.fullmatch(value))


def verify_manifest(manifest: Mapping, artifacts: Mapping[str, bytes]) -> str:
    """Return the release ID after checking an independently trusted manifest.

    The caller supplies local bytes and authenticates the manifest separately.
    This check does not deserialize weights or activate a candidate.
    """
    if not isinstance(manifest, Mapping) or manifest.keys() != {"schema_version", "release", "sha256"}:
        raise ValueError("Invalid release manifest fields")
    schema = manifest["schema_version"]
    release = manifest["release"]
    hashes = manifest["sha256"]
    if type(schema) is not int or schema != 1 or not _valid_release(release):
        raise ValueError("Invalid release manifest version")
    if (not isinstance(hashes, Mapping) or hashes.keys() != _FILES
            or not isinstance(artifacts, Mapping) or artifacts.keys() != _FILES):
        raise ValueError("A complete release requires model, tokenizer, labels, and configuration")
    for name in sorted(_FILES):
        expected, data = hashes[name], artifacts[name]
        if not isinstance(expected, str) or not _DIGEST.fullmatch(expected):
            raise ValueError(f"Invalid SHA-256 for {name}")
        if not isinstance(data, bytes) or not data or sha256(data).hexdigest() != expected:
            raise ValueError(f"Artifact integrity check failed for {name}")
    return release


def protected_releases(
    approvals: Sequence[str], *, active: str | None, rollback: str | None,
) -> frozenset[str]:
    """Select the last three approved releases and the active and rollback releases.

    Approval history is supplied oldest first. Invalid or incomplete history
    aborts planning, so a missing active or rollback reference cannot be ignored.
    No filesystem or registry changes are performed.
    """
    if (not isinstance(approvals, Sequence) or isinstance(approvals, (str, bytes))
            or not all(_valid_release(item) for item in approvals)):
        raise ValueError("An ordered approval history is required")
    approved = set(approvals)
    if len(approved) != len(approvals):
        raise ValueError("Approval history contains duplicate releases")
    protected = set(approvals[-3:])
    for name, version in (("active", active), ("rollback", rollback)):
        if version is not None:
            if not _valid_release(version) or version not in approved:
                raise ValueError(f"Unknown {name} release")
            protected.add(version)
    return frozenset(protected)


def _unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate manifest field")
        result[key] = value
    return result


def verify_protected_artifacts(
    approvals: Sequence[str], *, active: str | None, rollback: str | None,
    trusted_manifest_hashes: Mapping[str, str], manifests: Mapping[str, bytes],
    artifacts_by_hash: Mapping[str, bytes],
) -> frozenset[str]:
    """Verify all protected local bundles and return the union of component hashes.

    Pins are independent inputs, never derived from the candidate manifests here.
    A failed check aborts the entire inventory. Absence from this set does not
    authorize deletion. No files are loaded, published or activated.
    """
    protected = protected_releases(approvals, active=active, rollback=rollback)
    components = set()
    for release in sorted(protected):
        raw = manifests.get(release)
        pin = trusted_manifest_hashes.get(release)
        if (not isinstance(raw, bytes) or not isinstance(pin, str)
                or not _DIGEST.fullmatch(pin) or sha256(raw).hexdigest() != pin):
            raise ValueError("Missing or mismatched manifest digest")
        manifest = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_fields)
        if not isinstance(manifest, dict) or manifest.get("release") != release:
            raise ValueError("Manifest does not identify the expected release")
        hashes = manifest.get("sha256")
        if not isinstance(hashes, dict) or not all(isinstance(h, str) for h in hashes.values()):
            raise ValueError("Invalid component references")
        artifacts = {name: artifacts_by_hash.get(digest, b"") for name, digest in hashes.items()}
        verify_manifest(manifest, artifacts)
        components.update(hashes.values())
    return frozenset(components)
