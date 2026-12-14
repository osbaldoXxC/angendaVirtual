"""Read-only local registry checks and transition proposals; never activates models.

Catalog and manifest hashes must be supplied from an independently trusted source.
These checks do not establish approval, production readiness or continuous service.
"""
import hashlib
import json
import re
from pathlib import Path


class RegistryError(ValueError):
    """Untrusted, incomplete or inconsistent registry evidence."""


def _hash(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value):
        raise RegistryError("invalid SHA-256")
    return value


def _read(root, relative, expected):
    if not isinstance(relative, str) or not relative or "\\" in relative:
        raise RegistryError("invalid artifact path")
    base = Path(root).resolve(strict=True)
    path = Path(relative)
    if path.is_absolute() or any(part in ("..", ".") for part in relative.split("/")):
        raise RegistryError("invalid artifact path")
    target = (base / path).resolve(strict=True)
    if not target.is_relative_to(base) or not target.is_file():
        raise RegistryError("artifact outside registry")
    content = target.read_bytes()
    if hashlib.sha256(content).hexdigest() != _hash(expected):
        raise RegistryError("artifact hash mismatch")
    return content


def _json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise RegistryError("duplicate JSON key")
            result[key] = value
        return result
    try:
        return json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(RegistryError("invalid JSON number")))
    except (ValueError, UnicodeDecodeError) as exc:
        raise RegistryError("invalid JSON") from exc


def verify_catalog(root, catalog_path, trusted_sha256):
    """Verify a locally supplied catalog, all manifests and all listed artifacts.

    The trusted digest is an external input, not obtained from the catalog. Catalog
    releases are ordered by approval, oldest first. Approval evidence is a reference,
    not proof that a human actually approved a release.
    """
    catalog = _json(_read(root, catalog_path, trusted_sha256))
    if not isinstance(catalog, dict) or set(catalog) != {"releases", "active", "rollback"}:
        raise RegistryError("invalid catalog")
    releases = catalog["releases"]
    if not isinstance(releases, list) or not releases:
        raise RegistryError("empty releases")
    ids = set()
    for entry in releases:
        if not isinstance(entry, dict) or set(entry) != {"version", "approval", "manifest", "manifest_sha256"}:
            raise RegistryError("invalid release")
        version = entry["version"]
        if not isinstance(version, str) or not version.strip() or version in ids:
            raise RegistryError("invalid or duplicate version")
        ids.add(version)
        if not isinstance(entry["approval"], str) or not entry["approval"].strip():
            raise RegistryError("missing approval reference")
        manifest = _json(_read(root, entry["manifest"], entry["manifest_sha256"]))
        if not isinstance(manifest, dict) or set(manifest) != {"version", "artifacts"} or manifest["version"] != version:
            raise RegistryError("invalid manifest version")
        artifacts = manifest["artifacts"]
        required = {"model", "tokenizer", "labels", "configuration", "metrics", "evidence"}
        if not isinstance(artifacts, dict) or not required.issubset(artifacts):
            raise RegistryError("incomplete manifest")
        for artifact in artifacts.values():
            if not isinstance(artifact, dict) or set(artifact) != {"path", "sha256"}:
                raise RegistryError("invalid artifact")
            _read(root, artifact["path"], artifact["sha256"])
    if catalog["active"] not in ids or catalog["rollback"] not in ids:
        raise RegistryError("unknown active or rollback version")
    return catalog


def protected_versions(verified_catalog):
    """Compute retention only; never remove a release or a shared artifact."""
    return frozenset([item["version"] for item in verified_catalog["releases"][-3:]]
                     + [verified_catalog["active"], verified_catalog["rollback"]])


def plan_transition(verified_catalog, target, *, explicit_approval, queue_free,
                    effective_ram, available_ram_samples, compatible, checks_passed):
    """Return a proposal from supplied snapshots, never a runtime authorization.

    Available RAM samples must cover coexistence, loading, warmup, switch and
    verification; swap is excluded by the caller. This cannot enforce global locking.
    """
    ids = {entry["version"] for entry in verified_catalog["releases"]}
    if target not in ids:
        raise RegistryError("unknown target")
    stages = {"coexistence", "loading", "warmup", "switch", "verification"}
    valid_samples = (type(effective_ram) is int and effective_ram > 0
                     and isinstance(available_ram_samples, dict)
                     and set(available_ram_samples) == stages
                     and all(type(v) is int and 0 <= v <= effective_ram
                             for v in available_ram_samples.values()))
    reserve = valid_samples and all(v * 5 >= effective_ram for v in available_ram_samples.values())
    ready = (explicit_approval is True and queue_free is True and compatible is True
             and checks_passed is True and reserve)
    return {"status": "proposal_ready" if ready else "blocked",
            "active": verified_catalog["active"], "target": target,
            "rollback_proposal": verified_catalog["rollback"],
            "reserve_passed": bool(reserve), "activation_performed": False}


def verify_local_components(root):
    """Verify integral_turn development components for evaluation only.

    This is not a release catalog and grants no approval or activation rights.
    """
    from .integral_turn import components
    items = components()
    if set(items) != {"primary", "secondary", "creation"}:
        raise RegistryError("unexpected components")
    for name, spec in items.items():
        folder = "weak" if name == "creation" else "frame-cycles"
        for filename, digest in spec["artifacts"].items():
            _read(root, f"{folder}/{spec['directory']}/{filename}", digest)
        _read(root, f"{folder}/{spec['crf_directory']}/entities.crfsuite", spec["crf_sha256"])
    return {"mode": "local_evaluation", "components": tuple(sorted(items)), "approved": False}
