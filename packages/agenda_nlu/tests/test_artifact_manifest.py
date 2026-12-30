import json
from hashlib import sha256
from unittest import TestCase

from agenda_nlu.artifact_manifest import protected_releases, verify_manifest, verify_protected_artifacts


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

    def inventory(self):
        releases = [f"v{i}" for i in range(6)]
        objects = {sha256(data).hexdigest(): data for data in self.artifacts.values()}
        manifests = {}
        for release in releases:
            model = release.encode()
            digest = sha256(model).hexdigest()
            objects[digest] = model
            hashes = dict(self.manifest["sha256"], model=digest)
            manifests[release] = json.dumps(dict(self.manifest, release=release, sha256=hashes)).encode()
        return dict(approvals=releases, active="v0", rollback="v1", artifacts_by_hash=objects,
                    manifests=manifests, trusted_manifest_hashes={
                        name: sha256(raw).hexdigest() for name, raw in manifests.items()
                    })

    def test_shared_components_and_old_rollback_are_verified_together(self):
        inventory = self.inventory()
        del inventory["manifests"]["v2"]  # outside this protection set
        expected = {sha256(name.encode()).hexdigest() for name in (
            "tokenizer", "labels", "configuration", "v0", "v1", "v3", "v4", "v5"
        )}
        self.assertEqual(verify_protected_artifacts(**inventory), expected)
        for raw in (b"v1", b"tokenizer"):
            with self.subTest(component=raw):
                broken = self.inventory()
                broken["artifacts_by_hash"][sha256(raw).hexdigest()] = b"modified"
                with self.assertRaisesRegex(ValueError, "integrity"):
                    verify_protected_artifacts(**broken)

    def test_manifest_is_pinned_before_decoding_and_bound_to_the_release(self):
        inventory = self.inventory()
        inventory["manifests"]["v0"] = b"not json"
        with self.assertRaisesRegex(ValueError, "digest"):
            verify_protected_artifacts(**inventory)
        for raw, message in (
            (inventory["manifests"]["v3"], "expected release"),
            (inventory["manifests"]["v1"].replace(b'{', b'{"release":"v1",', 1), "Duplicate"),
            (inventory["manifests"]["v1"].replace(b'"model":', b'"model":"ignored","model":'), "Duplicate"),
        ):
            with self.subTest(reason=message):
                fixture = self.inventory()
                fixture["manifests"]["v1"] = raw
                fixture["trusted_manifest_hashes"]["v1"] = sha256(raw).hexdigest()
                with self.assertRaisesRegex(ValueError, message):
                    verify_protected_artifacts(**fixture)
