import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from agenda_nlu.model_registry import (RegistryError, plan_transition,
                                       protected_versions, verify_catalog,
                                       verify_local_components)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def make_catalog(root):
    releases = []
    for version in range(5):
        artifacts = {}
        for role in ("model", "tokenizer", "labels", "configuration", "metrics", "evidence"):
            name = f"{version}-{role}"
            data = name.encode()
            (root / name).write_bytes(data)
            artifacts[role] = {"path": name, "sha256": sha(data)}
        raw = json.dumps({"version": str(version), "artifacts": artifacts}).encode()
        name = f"manifest-{version}.json"
        (root / name).write_bytes(raw)
        releases.append({"version": str(version), "approval": f"approval-{version}",
                         "manifest": name, "manifest_sha256": sha(raw)})
    catalog = {"releases": releases, "active": "0", "rollback": "1"}
    raw = json.dumps(catalog).encode()
    (root / "catalog.json").write_bytes(raw)
    return catalog, sha(raw)


class ModelRegistryTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_integrity_and_retention(self):
        catalog, digest = make_catalog(self.root)
        checked = verify_catalog(self.root, "catalog.json", digest)
        self.assertEqual(checked, catalog)
        self.assertEqual(protected_versions(checked), {"0", "1", "2", "3", "4"})
        (self.root / "3-model").write_bytes(b"tampered")
        with self.assertRaises(RegistryError):
            verify_catalog(self.root, "catalog.json", digest)

    def test_catalog_and_manifest_tampering(self):
        _, digest = make_catalog(self.root)
        with self.assertRaises(RegistryError):
            verify_catalog(self.root, "catalog.json", "0" * 64)
        (self.root / "manifest-0.json").write_text("{}")
        with self.assertRaises(RegistryError):
            verify_catalog(self.root, "catalog.json", digest)

    def test_path_escape_is_rejected(self):
        catalog, _ = make_catalog(self.root)
        catalog["releases"][0]["manifest"] = "../outside"
        raw = json.dumps(catalog).encode()
        (self.root / "catalog.json").write_bytes(raw)
        with self.assertRaises(RegistryError):
            verify_catalog(self.root, "catalog.json", sha(raw))

    def test_transition_is_only_a_proposal_and_fails_closed(self):
        _, digest = make_catalog(self.root)
        catalog = verify_catalog(self.root, "catalog.json", digest)
        samples = dict.fromkeys(("coexistence", "loading", "warmup", "switch", "verification"), 20)
        args = dict(explicit_approval=True, queue_free=True, effective_ram=100,
                    available_ram_samples=samples, compatible=True, checks_passed=True)
        result = plan_transition(catalog, "4", **args)
        self.assertEqual(result["status"], "proposal_ready")
        self.assertFalse(result["activation_performed"])
        self.assertEqual(result["rollback_proposal"], "1")
        for field in ("explicit_approval", "queue_free", "compatible", "checks_passed"):
            with self.subTest(field=field):
                self.assertEqual(plan_transition(catalog, "4", **dict(args, **{field: False}))["status"], "blocked")
        self.assertEqual(plan_transition(catalog, "4", **dict(args, available_ram_samples={**samples, "warmup": 19}))["status"], "blocked")
        self.assertEqual(plan_transition(catalog, "4", **dict(args, available_ram_samples={}))["status"], "blocked")
        self.assertEqual(catalog["active"], "0")

    def test_local_components_verify_all_hashes_without_approval(self):
        specs = {}
        for name in ("primary", "secondary", "creation"):
            folder = "weak" if name == "creation" else "frame-cycles"
            for directory, filename in ((name, "model"), (name + "-crf", "entities.crfsuite")):
                path = self.root / folder / directory / filename
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"synthetic")
            specs[name] = {"directory": name, "artifacts": {"model": sha(b"synthetic")},
                           "crf_directory": name + "-crf", "crf_sha256": sha(b"synthetic")}
        with patch("agenda_nlu.integral_turn.components", return_value=specs):
            result = verify_local_components(self.root)
            self.assertEqual(result["components"], ("creation", "primary", "secondary"))
            self.assertFalse(result["approved"])
            for name in specs:
                folder = "weak" if name == "creation" else "frame-cycles"
                for directory, filename in ((name, "model"), (name + "-crf", "entities.crfsuite")):
                    path = self.root / folder / directory / filename
                    with self.subTest(component=name, artifact=filename):
                        path.write_bytes(b"bad")
                        with self.assertRaises(RegistryError):
                            verify_local_components(self.root)
                        path.write_bytes(b"synthetic")


if __name__ == "__main__":
    unittest.main()
