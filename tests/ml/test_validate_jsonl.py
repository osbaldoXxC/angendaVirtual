import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[2] / "tools" / "ml" / "validate_jsonl.py"


class JsonlValidatorTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def write(self, name, records):
        path = self.root / name
        path.write_text("".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records), encoding="utf-8")
        return str(path)

    def run_validator(self, *splits):
        command = [sys.executable, "-X", "utf8", str(SCRIPT), "--text", "text", "--entities", "entities", "--start", "start", "--end", "end", "--value", "value", "--id-field", "id", "--group-field", "template", "--optional-group-field", "speaker"]
        for name, path in splits:
            command.extend(["--split", name, path])
        return subprocess.run(command, capture_output=True, text=True, encoding="utf-8", check=False)

    def test_unicode_offsets_use_code_points_and_no_overlap(self):
        path = self.write("train.jsonl", [{"id": "1", "text": "😀 José mañana", "entities": [{"start": 2, "end": 6, "value": "José"}, {"start": 7, "end": 13, "value": "mañana"}], "template": "a"}])
        result = self.run_validator(("train", path))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_invalid_spans_and_sensitive_text_are_not_printed(self):
        secret = "ejemplo ficticio reservado"
        path = self.write("train.jsonl", [{"id": "1", "text": secret, "template": "a", "entities": [{"start": 0, "end": 7, "value": "incorrecto"}, {"start": 4, "end": 10, "value": secret[4:10]}, {"start": True, "end": 2, "value": "xx"}]}])
        result = self.run_validator(("train", path))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("valor no coincide", result.stderr)
        self.assertIn("solapadas", result.stderr)
        self.assertIn("offset Unicode", result.stderr)
        self.assertNotIn(secret, result.stdout + result.stderr)

    def test_duplicate_ids_text_and_group_leakage(self):
        train = self.write("train.jsonl", [{"id": "1", "text": "uno", "entities": [], "template": "misma"}])
        test = self.write("test.jsonl", [{"id": "1", "text": "uno", "entities": [], "template": "misma"}])
        result = self.run_validator(("train", train), ("test", test))
        self.assertEqual(result.returncode, 1)
        self.assertIn("identificador duplicado", result.stderr)
        self.assertIn("texto duplicado", result.stderr)
        self.assertIn("grupo presente en varios splits", result.stderr)

    def test_malformed_json_duplicate_keys_and_empty_input(self):
        path = self.root / "broken.jsonl"
        path.write_text('{"x": 1, "x": 2}\n{mal\n', encoding="utf-8")
        result = self.run_validator(("train", str(path)))
        self.assertEqual(result.stderr.count("JSON inválido"), 2)
        empty = self.write("empty.jsonl", [])
        self.assertEqual(self.run_validator(("train", empty)).returncode, 1)

    def test_non_json_constants_are_rejected_in_additional_fields(self):
        for invalid_number in (float("nan"), float("inf"), float("-inf")):
            with self.subTest(invalid_number=invalid_number):
                record = {
                    "id": "1",
                    "text": "uno",
                    "entities": [],
                    "template": "a",
                    "extra": invalid_number,
                }
                path = self.write("train.jsonl", [record])
                result = self.run_validator(("train", path))
                self.assertEqual(result.returncode, 1)
                self.assertIn("JSON inválido", result.stderr)

    def test_lone_surrogate_does_not_crash(self):
        path = self.root / "surrogate.jsonl"
        path.write_text('{"id":"1","text":"\\ud800","template":"a","entities":[]}\n', encoding="utf-8")
        result = self.run_validator(("train", str(path)))
        self.assertEqual(result.returncode, 1)
        self.assertIn("texto Unicode inválido", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_required_group_is_checked_and_optional_group_may_be_missing(self):
        path = self.write("train.jsonl", [{"id": "1", "text": "uno", "entities": []}])
        result = self.run_validator(("train", path))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.count("grupo inválido"), 1)


if __name__ == "__main__":
    unittest.main()
