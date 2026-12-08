import json
import importlib.util
import io
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "tools" / "ml" / "split_hashes.py"
SPEC = importlib.util.spec_from_file_location("split_hashes", SCRIPT)
split_hashes = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(split_hashes)


def changed_metadata(original, **changes):
    values = {
        name: getattr(original, name)
        for name in ("st_mode", "st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns")
    }
    values.update(changes)
    return SimpleNamespace(**values)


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

    def test_observed_change_during_read_fails_without_exposing_path_or_text(self):
        original = self.first.stat()
        changed = changed_metadata(original, st_mtime_ns=original.st_mtime_ns + 1)
        output, errors = io.StringIO(), io.StringIO()
        with patch.object(split_hashes.os, "fstat", side_effect=[original, changed]):
            with redirect_stdout(output), redirect_stderr(errors):
                result = split_hashes.main(["create", "--split", "train", str(self.first)])
        self.assertEqual(result, 1)
        self.assertEqual(output.getvalue(), "")
        self.assertNotIn("private-file-name", errors.getvalue())
        self.assertNotIn("fictional", errors.getvalue())

    def test_path_replacement_after_read_is_rejected(self):
        original = self.first.stat()
        replacement = changed_metadata(original, st_ino=original.st_ino + 1)
        with patch.object(Path, "stat", return_value=replacement):
            with self.assertRaises(ValueError):
                split_hashes.file_digest(self.first, original)

    def test_path_replacement_before_open_is_rejected_without_exposing_data(self):
        output, errors = io.StringIO(), io.StringIO()
        with self.second.open("rb") as replacement:
            with patch.object(Path, "open", return_value=replacement):
                with redirect_stdout(output), redirect_stderr(errors):
                    result = split_hashes.main(
                        ["create", "--split", "train", str(self.first)]
                    )
        self.assertEqual(result, 1)
        self.assertEqual(output.getvalue(), "")
        self.assertNotIn("private-file-name", errors.getvalue())
        self.assertNotIn("fictional", errors.getvalue())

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
