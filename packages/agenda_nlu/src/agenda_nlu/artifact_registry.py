"""Ephemeral private-object and release registry for isolated simulations.

The principal is a fixture identifier, not an authentication credential. The
host must enforce real authorization and trust the manifest digest separately.
No network, filesystem, model deserialization or production activation occurs.
"""
from hashlib import sha256
import json
from threading import RLock

from .artifact_manifest import (
    _unique_fields, protected_releases, verify_manifest, verify_protected_artifacts,
)


class LocalArtifactRegistry:
    def __init__(self, principal: str):
        if not isinstance(principal, str) or not principal.strip():
            raise ValueError("A fixture principal is required")
        self._principal = principal
        self._lock = RLock()
        self._objects = {}
        self._manifests = {}
        self._pins = {}
        self._approvals = []
        self._active = None
        self._rollback = None
        self._revision = 0

    def _authorize(self, principal):
        if principal != self._principal:
            raise PermissionError("Private fixture registry")

    def _check_revision(self, revision):
        if type(revision) is not int or revision != self._revision:
            raise ValueError("Stale registry revision")

    def snapshot(self, principal):
        with self._lock:
            self._authorize(principal)
            return {
                "revision": self._revision,
                "approved": tuple(self._approvals),
                "active": self._active,
                "rollback": self._rollback,
                "protected": protected_releases(
                    self._approvals, active=self._active, rollback=self._rollback,
                ),
            }

    def register(self, principal, revision, manifest_bytes, trusted_digest, artifacts):
        """Register a pinned, verified release atomically in the private fixture."""
        with self._lock:
            self._authorize(principal)
            self._check_revision(revision)
            if (not isinstance(manifest_bytes, bytes) or
                    not isinstance(trusted_digest, str) or
                    sha256(manifest_bytes).hexdigest() != trusted_digest):
                raise ValueError("Manifest pin mismatch")
            manifest = json.loads(manifest_bytes.decode("utf-8"), object_pairs_hook=_unique_fields)
            release = verify_manifest(manifest, artifacts)
            if release in self._pins:
                raise ValueError("Release already registered")
            objects = {sha256(value).hexdigest(): value for value in artifacts.values()}
            self._objects.update(objects)
            self._manifests[release] = manifest_bytes
            self._pins[release] = trusted_digest
            self._approvals.append(release)
            self._revision += 1
            return self._revision

    def _verify(self, active, rollback):
        return verify_protected_artifacts(
            self._approvals, active=active, rollback=rollback,
            trusted_manifest_hashes=self._pins, manifests=self._manifests,
            artifacts_by_hash=self._objects,
        )

    def activate(self, principal, revision, release):
        """Switch the simulated active release; preserve the prior one for rollback."""
        with self._lock:
            self._authorize(principal)
            self._check_revision(revision)
            if release not in self._approvals:
                raise ValueError("Unknown release")
            if release == self._active:
                raise ValueError("Release already active")
            self._verify(release, self._active)
            self._rollback = self._active
            self._active = release
            self._revision += 1
            return self._revision

    def rollback(self, principal, revision):
        with self._lock:
            self._authorize(principal)
            self._check_revision(revision)
            if self._rollback is None:
                raise ValueError("No rollback release")
            self._verify(self._rollback, self._active)
            self._active, self._rollback = self._rollback, self._active
            self._revision += 1
            return self._revision

    def retention_plan(self, principal):
        """Calculate protected releases and objects; never delete an object."""
        with self._lock:
            self._authorize(principal)
            hashes = self._verify(self._active, self._rollback)
            return {
                "revision": self._revision,
                "protected_releases": protected_releases(
                    self._approvals, active=self._active, rollback=self._rollback,
                ),
                "protected_hashes": hashes,
            }
