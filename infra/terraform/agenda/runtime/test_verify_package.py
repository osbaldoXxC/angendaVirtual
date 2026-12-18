"""Small offline OCI fixtures for the package verifier. No Docker calls."""
from io import BytesIO
import hashlib
import json
from pathlib import Path
import runpy
import tarfile
from tempfile import TemporaryDirectory
import unittest

verify = runpy.run_path(str(Path(__file__).with_name("verify-package.py")))["verify"]
REVISION = "a" * 40
DIGEST = "sha256:" + "b" * 64


def payload(value):
    return json.dumps(value, sort_keys=True).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def add_file(archive, name, data):
    entry = tarfile.TarInfo(name)
    entry.size = len(data)
    archive.addfile(entry, BytesIO(data))


class VerifyPackageTest(unittest.TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.lock = {'oci_arm64': {}}

    def archive(self, role, architecture="arm64", revision=REVISION):
        config = {"os": "linux", "architecture": architecture, "config": {}}
        if role == "backend":
            config["config"] = {"User": "node", "Labels": {"org.opencontainers.image.revision": revision}}
        config_blob = payload(config)
        config_sha = digest(config_blob)
        config_path = f"blobs/sha256/{config_sha}"
        image = {"config": {"digest": f"sha256:{config_sha}"}, "layers": []}
        image_blob = payload(image)
        image_sha = digest(image_blob)
        source = REVISION if role == 'backend' else f"{'nginx' if role == 'proxy' else role}:test@{DIGEST}"
        if role != 'backend':
            self.lock[role] = source
            self.lock['oci_arm64'][role] = f'sha256:{image_sha}'
        index = {"manifests": [{
            "mediaType": "application/vnd.oci.image.manifest.v1+json",
            "digest": f"sha256:{image_sha}",
        }]}
        ref = f"agenda-t029-package/{role}:{REVISION[:12]}-arm64"
        archive_path = self.root / f"{role}.tar"
        with tarfile.open(archive_path, "w") as tar:
            add_file(tar, config_path, config_blob)
            add_file(tar, f"blobs/sha256/{image_sha}", image_blob)
            add_file(tar, "index.json", payload(index))
            add_file(tar, "manifest.json", payload([{"RepoTags": [ref], "Config": config_path, "Layers": []}]))
        return {
            "role": role, "ref": ref, "file": archive_path.name,
            "source": source,
            "bytes": archive_path.stat().st_size,
            "sha256": digest(archive_path.read_bytes()),
        }

    def package(self, **changes):
        entries = [self.archive(role, **changes.get(role, {})) for role in ("backend", "postgres", "proxy")]
        data = payload({"schema_version": 1, "platform": "linux/arm64", "revision": REVISION, "images": entries})
        (self.root / "manifest.json").write_bytes(data)
        return digest(data)

    def validate(self, expected):
        return verify(self.root, expected, self.lock)

    def test_good_package(self):
        entries = self.validate(self.package())
        self.assertEqual(len(entries), 3)
        self.assertTrue(all(e[2].startswith("sha256:") for e in entries))

    def test_wrong_trusted_hash(self):
        self.package()
        with self.assertRaisesRegex(ValueError, "Manifest SHA-256 mismatch"):
            self.validate("0" * 64)

    def test_same_size_image_change(self):
        expected = self.package()
        image = self.root / "proxy.tar"
        data = image.read_bytes()
        image.write_bytes(data[:-1] + bytes([data[-1] ^ 1]))
        with self.assertRaisesRegex(ValueError, "Archive SHA-256 mismatch for proxy"):
            self.validate(expected)

    def test_unexpected_file(self):
        expected = self.package()
        (self.root / ".env").write_text("synthetic=unsafe_to_transfer", encoding="ascii")
        with self.assertRaisesRegex(ValueError, "Unexpected package directory contents"):
            self.validate(expected)

    def test_mismatched_platform(self):
        with self.assertRaisesRegex(ValueError, "backend is not Linux ARM64"):
            self.validate(self.package(backend={"architecture": "amd64"}))

    def test_mismatched_backend_revision(self):
        with self.assertRaisesRegex(ValueError, "Wrong backend revision"):
            self.validate(self.package(backend={"revision": "0" * 40}))


    def test_mismatched_pinned_oci_digest(self):
        expected = self.package()
        self.lock['oci_arm64']['proxy'] = DIGEST
        with self.assertRaisesRegex(ValueError, 'Locked ARM64 OCI digest differs for proxy'):
            self.validate(expected)

    def test_mismatched_pinned_source(self):
        expected = self.package()
        self.lock['postgres'] = 'postgres:test2@' + DIGEST
        with self.assertRaisesRegex(ValueError, 'Locked source differs for postgres'):
            self.validate(expected)


if __name__ == "__main__":
    unittest.main()
