from hashlib import sha256
from unittest import TestCase

from agenda_nlu.artifact_manifest import protected_releases, verify_manifest


class ArtifactManifestTests(TestCase):
    def setUp(self):
        self.artifacts = {name: name.encode() for name in ("model", "tokenizer", "labels", "configuration")}
        self.manifest = {
            "schema_version": 1,
            "release": "nlu-fixture-v1",
            "sha256": {name: sha256(data).hexdigest() for name, data in self.artifacts.items()},
        }

    def test_verifies_complete_fictitious_release(self):
        self.assertEqual(verify_manifest(self.manifest, self.artifacts), "nlu-fixture-v1")

    def test_rejects_malformed_manifest_and_modified_bytes(self):
        with self.assertRaisesRegex(ValueError, "integrity"):
            verify_manifest(self.manifest, dict(self.artifacts, tokenizer=b"modified"))
        self.manifest["sha256"]["labels"] = "0" * 63
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            verify_manifest(self.manifest, self.artifacts)
        with self.assertRaisesRegex(ValueError, "complete release"):
            verify_manifest(self.manifest, {name: data for name, data in self.artifacts.items() if name != "model"})

    def test_protects_latest_three_and_older_live_versions(self):
        releases = tuple(f"v{i}" for i in range(1, 8))
        self.assertEqual(
            protected_releases(releases, active="v1", rollback="v3"),
            {"v1", "v3", "v5", "v6", "v7"},
        )
        self.assertEqual(protected_releases((), active=None, rollback=None), set())

    def test_unknown_and_duplicate_versions_stop_retention_planning(self):
        with self.assertRaisesRegex(ValueError, "Unknown rollback"):
            protected_releases(("v1", "v2"), active="v1", rollback="v3")
        with self.assertRaisesRegex(ValueError, "duplicate"):
            protected_releases(("v1", "v1"), active="v1", rollback=None)
