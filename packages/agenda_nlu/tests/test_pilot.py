from pathlib import Path
import json
from tempfile import TemporaryDirectory
from unittest import TestCase

from agenda_nlu.pilot import annotate, candidates, compare, digest, progress, read_historical_review, to_codepoint
from agenda_nlu.pilot_cli import guide_version, render
from agenda_nlu.pilot_consensus import prepare_adjudicated
from agenda_nlu.grouped_split import SplitConfig
from agenda_nlu.semantic_catalog import load_catalog


class PilotTests(TestCase):
    def setUp(self):
        self.catalog = load_catalog()
        self.version = guide_version(self.catalog)
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "annotations.jsonl"

    def test_original_and_growth(self):
        rows = candidates()
        report = progress(rows, self.catalog)
        self.assertEqual((report["candidates"], report["remaining"]), (500, 4500))
        self.assertEqual(list(report["scenarios"].values()), [25] * 20)
        self.assertFalse(report["training_approved"])
        row = dict(next(iter(rows.values())), id="fixture", text="</script><script>alert(1)</script>")
        self.path.write_text(json.dumps(row), "utf8")
        expanded = candidates(self.path)
        self.assertEqual(len(expanded), 501)
        self.assertNotIn(row["text"], render(expanded, self.catalog))
        with self.assertRaises(ValueError):
            candidates(self.path, self.path)

    def test_original_offsets(self):
        text = "🙂 con Jose\u0301"
        item = dict(start=7, end=12, label="RELATED_PERSON", value="Jose\u0301")
        spans, bio = annotate(text, [item], self.catalog, unit="utf16")
        self.assertEqual((spans[0].start, spans[0].end), (6, 11))
        self.assertEqual(bio[-5], (6, 7, "B-RELATED_PERSON"))
        self.assertEqual(bio[-1], (10, 11, "I-RELATED_PERSON"))
        with self.assertRaises(ValueError):
            to_codepoint(text, 1)
        for invalid in ([item, item], [dict(item, value="José")], [dict(item, start=False)]):
            with self.assertRaises(ValueError):
                annotate(text, invalid, self.catalog, unit="utf16")

    def test_independence_coverage_and_multiple_actions(self):
        rows = {
            "demo": {"text": "a y b"},
            "demo-2": {"text": "Programa un ensayo"},
            "demo-3": {"text": "Añade una cita de prueba"},
            "demo-4": {"text": "Crea un evento ficticio"},
        }
        recorded_at = "2026-12-12T15:00:00Z"
        items = {
            key: dict(id=key, text_sha256=digest(row["text"].encode("utf8")),
                      guide_version=self.version, recorded_at=recorded_at,
                      evidence_reference="test", intents=["CREATE_EVENT"], flags=[], entities=[])
            for key, row in rows.items()
        }
        item = items["demo"]
        item.update(intents=["CREATE_EVENT", "CREATE_EVENT"], flags=["multiple"])

        def read(who, **changes):
            self.path.write_text("\n".join(
                json.dumps(dict(review, reviewer_id=who, **(changes if key == "demo" else {})))
                for key, review in items.items()
            ), "utf8")
            return read_historical_review(self.path, rows, self.catalog, self.version)

        first = read("test1")
        for same in ("test1", "TEST1"):
            with self.assertRaises(ValueError):
                compare(first, read(same))
        second = read("test2", flags=["negative", "multiple"])
        result = compare(first, second)
        self.assertEqual(len(result["conflicts"]), 1)
        self.assertEqual(result["conflicts"][0]["second_flags"], ["multiple", "negative"])
        self.assertFalse(result["training_approved"])
        for change in (dict(flags=[]), dict(text_sha256="x"), dict(guide_version="x"),
                       dict(intents=["NEW", "NEW"])):
            with self.assertRaises(ValueError):
                read("test1", **change)

        decisions = [
            dict(id=key, intents=review["intents"], flags=review["flags"], entities=[],
                 template_family=f"fixture-{key}", speaker=f"speaker-{key}", rationale="unit",
                 discussion_reference="test-only", version="fixture",
                 ratifications=[dict(reviewer_id=code, recorded_at=recorded_at,
                                     evidence_reference="test/" + code) for code in ("test1", "test2")])
            for key, review in items.items()
        ]
        args = (rows, self.catalog, first, second, decisions, SplitConfig("fixture", 1, 1, 1, 1))
        with self.assertRaises(ValueError):
            prepare_adjudicated(*args, verify_evidence=lambda *_: False)
        corpus = prepare_adjudicated(*args, verify_evidence=lambda *_: True)
        self.assertEqual(corpus.dataset.split.counts, {"train": 1, "validation": 1, "test": 1, "holdout": 1})
        self.assertEqual(corpus.actions["demo"], tuple(item["intents"]))
        self.assertEqual(corpus.needs_separate_evaluation, {"demo"})
        decisions[0]["ratifications"].pop()
        with self.assertRaises(ValueError):
            prepare_adjudicated(*args, verify_evidence=lambda *_: True)
