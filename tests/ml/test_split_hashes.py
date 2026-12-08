import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[2] / "tools" / "ml" / "split_hashes.py"


class SplitHashesTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.first = self.directory / "private-file-name-a.jsonl"
        self.second = self.directory / "private-file-name-b.jsonl"
        self.manifest = self.directory / "manifest.json"
        self.first.write_bytes(b'{"text":"fictional one"}\n')
        self.second.write_bytes('{"text":"fictional dos ñ"}\n'.encode("utf-8"))

    def run_tool(self, *args):
        return subprocess.run(
            [sys.executable, "-B", str(SCRIPT), *map(str, args)],
            text=True,
            encoding="utf-8",
            capture_output=True,
            check=False,
        )

    def create(self):
        return self.run_tool("create", "--split", "train", self.first,
                             "--split", "test", self.second)

    def verify(self):
        return self.run_tool("verify", "--manifest", self.manifest,
                             "--split", "test", self.second,
                             "--split", "train", self.first)

    def test_reproducible_and_verifiable_without_paths_or_text(self):
        result = self.create()
        self.assertEqual(result.returncode, 0)
        self.assertNotIn("fictional", result.stdout)
        self.assertNotIn("private-file-name", result.stdout)
        manifest = json.loads(result.stdout)
        self.assertEqual(manifest["version"], 1)
        self.assertEqual(manifest["splits"]["train"]["bytes"], len(self.first.read_bytes()))
        self.manifest.write_text(result.stdout, encoding="utf-8")
        self.assertEqual(self.verify().returncode, 0)
        self.assertEqual(result.stdout, self.create().stdout)

    def test_change_of_byte_or_line_endings_fails(self):
        self.manifest.write_text(self.create().stdout, encoding="utf-8")
        self.first.write_bytes(self.first.read_bytes().replace(b"\n", b"\r\n"))
        self.assertNotEqual(self.verify().returncode, 0)

    def test_repeated_file_name_and_identical_contents_are_rejected(self):
        self.assertNotEqual(self.run_tool("create", "--split", "train", self.first,
                                         "--split", "test", self.first).returncode, 0)
        self.assertNotEqual(self.run_tool("create", "--split", "train", self.first,
                                         "--split", "train", self.second).returncode, 0)
        self.second.write_bytes(self.first.read_bytes())
        self.assertNotEqual(self.create().returncode, 0)

    def test_manifest_validation_rejects_invalid_json_and_types(self):
        for content in (
            '{"version":1,"version":1,"splits":{}}',
            '{"version":true,"splits":{}}',
            '{"version":1,"splits":{"train":{"sha256":"x","bytes":NaN}}}',
            '{"version":1,"splits":{"train":{"sha256":"' + 'a' * 64 + '","bytes":true}}}',
            '{"version":1,"splits":{"train":{"sha256":"' + 'a' * 64 + '","bytes":1},"test":{"sha256":"' + 'a' * 64 + '","bytes":1}}}',
        ):
            with self.subTest(content=content):
                self.manifest.write_text(content, encoding="utf-8")
                self.assertNotEqual(self.verify().returncode, 0)

    def test_missing_files_and_mismatched_splits_do_not_expose_paths(self):
        self.manifest.write_text(self.create().stdout, encoding="utf-8")
        self.second.unlink()
        result = self.verify()
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("private-file-name", result.stderr)
        result = self.run_tool("verify", "--manifest", self.manifest,
                               "--split", "train", self.first)
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
