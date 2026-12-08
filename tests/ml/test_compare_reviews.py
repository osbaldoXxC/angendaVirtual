import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[2] / "tools" / "ml" / "compare_reviews.py"


class CompareReviewsTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def write(self, name, records):
        path = self.root / name
        path.write_text("".join(json.dumps(record, ensure_ascii=False) + "\n" for record in records), encoding="utf-8")
        return str(path)

    def run_compare(self, first, second, reviewer1="uno", reviewer2="dos"):
        command = [sys.executable, "-X", "utf8", str(SCRIPT), "--review", reviewer1, first, "--review", reviewer2, second, "--id-field", "id", "--text", "text", "--intent", "intent", "--entities", "entities", "--entity-type", "type", "--start", "start", "--end", "end", "--value", "value"]
        return subprocess.run(command, capture_output=True, text=True, encoding="utf-8", check=False)

    def test_identical_reviews_match_by_id_and_entity_order(self):
        first = [{"id": "a", "text": "😀 José hoy", "intent": "agenda", "entities": [{"type": "persona", "start": 2, "end": 6, "value": "José"}, {"type": "fecha", "start": 7, "end": 10, "value": "hoy"}]}, {"id": "b", "text": "hola", "intent": "saludo", "entities": []}]
        second = [first[1], {**first[0], "entities": list(reversed(first[0]["entities"]))}]
        result = self.run_compare(self.write("one.jsonl", first), self.write("two.jsonl", second))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("incidencias: 0", result.stdout)

    def test_disagreement_and_missing_records_do_not_print_private_values(self):
        secret = "ejemplo ficticio reservado"
        first = [{"id": "secreto-id", "text": secret, "intent": "privado", "entities": []}, {"id": "missing", "text": "otro", "intent": "saludo", "entities": []}]
        second = [{"id": "secreto-id", "text": secret, "intent": "distinto", "entities": [{"type": "persona", "start": 0, "end": 7, "value": "ejemplo"}]}, {"id": "extra", "text": "nuevo", "intent": "otro", "entities": []}]
        result = self.run_compare(self.write("one.jsonl", first), self.write("two.jsonl", second))
        self.assertEqual(result.returncode, 1)
        self.assertIn("intención diferente", result.stderr)
        self.assertIn("entidades diferentes", result.stderr)
        self.assertIn("falta en revisión 1", result.stderr)
        self.assertIn("falta en revisión 2", result.stderr)
        for value in (secret, "secreto-id", "privado", "distinto"):
            self.assertNotIn(value, result.stdout + result.stderr)

    def test_different_text_is_not_treated_as_agreement(self):
        first = [{"id": "1", "text": "antes", "intent": "i", "entities": []}]
        second = [{"id": "1", "text": "después", "intent": "i", "entities": []}]
        result = self.run_compare(self.write("one.jsonl", first), self.write("two.jsonl", second))
        self.assertEqual(result.returncode, 1)
        self.assertIn("texto diferente", result.stderr)

    def test_requires_distinct_reviewers_and_files(self):
        record = [{"id": "1", "text": "a", "intent": "i", "entities": []}]
        first = self.write("one.jsonl", record)
        second = self.write("two.jsonl", record)
        self.assertNotEqual(self.run_compare(first, second, "Ana", " ana ").returncode, 0)
        self.assertNotEqual(self.run_compare(first, first).returncode, 0)

    def test_invalid_records_never_produce_success(self):
        record = {"id": "1", "text": "abc", "intent": "i", "entities": [{"type": "e", "start": 0, "end": 4, "value": "abc"}]}
        valid = [{"id": "1", "text": "abc", "intent": "i", "entities": []}]
        result = self.run_compare(self.write("one.jsonl", [record]), self.write("two.jsonl", valid))
        self.assertEqual(result.returncode, 1)
        self.assertIn("registro inválido", result.stderr)
        duplicate = self.write("duplicates.jsonl", valid + valid)
        self.assertEqual(self.run_compare(duplicate, self.write("valid.jsonl", valid)).returncode, 1)
        empty = self.write("empty.jsonl", [])
        self.assertEqual(self.run_compare(empty, self.write("other.jsonl", valid)).returncode, 1)

    def test_invalid_json_unicode_overlap_and_entity_value(self):
        valid = [{"id": "1", "text": "abc", "intent": "i", "entities": []}]
        other = self.write("other.jsonl", valid)
        invalid_lines = [
            '{"id":"1","id":"2"}',
            '{"id":"1","text":"abc","intent":"i","entities":[],"extra":NaN}',
            '{"id":"1","text":"\\ud800","intent":"i","entities":[]}',
            json.dumps({"id": "1", "text": "abc", "intent": "i", "entities": [{"type": "a", "start": 0, "end": 2, "value": "ab"}, {"type": "b", "start": 1, "end": 3, "value": "bc"}]}),
            json.dumps({"id": "1", "text": "abc", "intent": "i", "entities": [{"type": "a", "start": 0, "end": 1, "value": "z"}]}),
        ]
        for index, line in enumerate(invalid_lines):
            with self.subTest(index=index):
                path = self.root / f"invalid-{index}.jsonl"
                path.write_text(line + "\n", encoding="utf-8")
                result = self.run_compare(str(path), other)
                self.assertEqual(result.returncode, 1)
                self.assertNotIn("Traceback", result.stderr)

    def test_invalid_record_ids_are_rejected_before_comparing(self):
        secret = "identificador ficticio reservado"
        record = {"text": "ejemplo", "intent": "i", "entities": []}
        cases = [
            ("array", [secret], [secret]),
            ("object", {"id": secret}, {"id": secret}),
            ("bool and integer", True, 1),
            ("number", 1.5, 1.5),
            ("empty string", "", ""),
        ]
        for case, first_id, second_id in cases:
            with self.subTest(case=case):
                first = self.write("one.jsonl", [{**record, "id": first_id}])
                second = self.write("two.jsonl", [{**record, "id": second_id}])
                result = self.run_compare(first, second)
                self.assertEqual(result.returncode, 1)
                self.assertIn("Revisión 1: línea 1: registro inválido", result.stderr)
                self.assertIn("Revisión 2: línea 1: registro inválido", result.stderr)
                self.assertNotIn("Traceback", result.stderr)
                self.assertNotIn(secret, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
