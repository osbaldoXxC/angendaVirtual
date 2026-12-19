import json
from hashlib import sha256
from unittest import TestCase

from agenda_nlu.artifact_registry import LocalArtifactRegistry


def bundle(release):
    artifacts = {
        name: (release + "-" + name).encode()
        for name in ("model", "tokenizer", "labels", "configuration")
    }
    manifest = {
        "schema_version": 1,
        "release": release,
        "sha256": {name: sha256(data).hexdigest() for name, data in artifacts.items()},
    }
    raw = json.dumps(manifest).encode()
    return raw, sha256(raw).hexdigest(), artifacts


class LocalArtifactRegistryTests(TestCase):
    def setUp(self):
        self.store = LocalArtifactRegistry("synthetic-owner")
        self.owner = "synthetic-owner"

    def register(self, release):
        revision = self.store.snapshot(self.owner)["revision"]
        return self.store.register(self.owner, revision, *bundle(release))

    def test_private_contract_and_failed_writes_leave_state_unchanged(self):
        self.register("v1")
        before = self.store.snapshot(self.owner)
        with self.assertRaises(PermissionError):
            self.store.snapshot("another-principal")
        with self.assertRaises(PermissionError):
            self.store.register("another-principal", 1, *bundle("v2"))
        raw, pin, artifacts = bundle("v2")
        with self.assertRaises(ValueError):
            self.store.register(self.owner, 1, raw, "0" * 64, artifacts)
        artifacts["model"] = b"altered"
        with self.assertRaises(ValueError):
            self.store.register(self.owner, 1, raw, pin, artifacts)
        with self.assertRaises(ValueError):
            self.store.register(self.owner, 0, *bundle("v2"))
        self.assertEqual(self.store.snapshot(self.owner), before)

    def test_activate_and_rollback_reject_stale_and_unknown_releases(self):
        self.register("v1")
        self.register("v2")
        self.assertEqual(self.store.activate(self.owner, 2, "v1"), 3)
        with self.assertRaises(ValueError):
            self.store.activate(self.owner, 2, "v2")
        with self.assertRaises(ValueError):
            self.store.activate(self.owner, 3, "unknown")
        self.assertEqual(self.store.activate(self.owner, 3, "v2"), 4)
        self.assertEqual(self.store.rollback(self.owner, 4), 5)
        state = self.store.snapshot(self.owner)
        self.assertEqual((state["active"], state["rollback"]), ("v1", "v2"))

    def test_retention_keeps_three_latest_and_old_active_and_rollback(self):
        self.register("v1")
        self.register("v2")
        self.store.activate(self.owner, 2, "v1")
        self.store.activate(self.owner, 3, "v2")
        for release in ("v3", "v4", "v5", "v6"):
            self.register(release)
        plan = self.store.retention_plan(self.owner)
        self.assertEqual(plan["protected_releases"], {"v1", "v2", "v4", "v5", "v6"})
        for release in plan["protected_releases"]:
            for value in bundle(release)[2].values():
                self.assertIn(sha256(value).hexdigest(), plan["protected_hashes"])
        self.assertEqual(self.store.snapshot(self.owner)["approved"], ("v1", "v2", "v3", "v4", "v5", "v6"))

    def test_corrupted_protected_object_prevents_switch_without_state_change(self):
        self.register("v1")
        self.register("v2")
        self.store.activate(self.owner, 2, "v1")
        self.store._objects[sha256(bundle("v2")[2]["model"]).hexdigest()] = b"altered"
        before = self.store.snapshot(self.owner)
        with self.assertRaises(ValueError):
            self.store.activate(self.owner, 3, "v2")
        self.assertEqual(self.store.snapshot(self.owner), before)
