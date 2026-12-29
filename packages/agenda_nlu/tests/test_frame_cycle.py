from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agenda_nlu import frame_cycle
from agenda_nlu.curation import encode
from agenda_nlu.frame_evaluation import details
from agenda_nlu.frame_scope import EXTERNAL, extend_scope
from agenda_nlu.intent_probe import key
from agenda_nlu.pilot import digest


class FrameCycleTest(unittest.TestCase):
    def test_snapshot_only_accepts_pinned_bytes_with_checkout_eol(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "development.jsonl"
            expected = b"{}\n"
            with patch.object(frame_cycle, "BASE_SHA", digest(expected)):
                for body in (expected, b"{}\r\n"):
                    path.write_bytes(body)
                    self.assertEqual(frame_cycle.read_snapshot(path), expected)
                    self.assertEqual(path.read_bytes(), body)
                path.write_bytes(b"[]\n")
                with self.assertRaises(ValueError):
                    frame_cycle.read_snapshot(path)

    def test_development_guard_and_external_family_isolation(self):
        data = [dict(id="a", group="a", text="Consulta mis citas", split="train"),
                dict(id="b", group="b", text="Crea una cita", split="validation")]
        for forbidden in ("holdout", "test"):
            with self.assertRaises(ValueError):
                extend_scope([*data, dict(data[0], split=forbidden)], [])
        rows, delta = extend_scope(data, ["Retira dinero en la sucursal"])
        self.assertEqual(rows[:2], data)
        self.assertEqual(len(rows) - len(data), delta["generated"])
        self.assertGreater(delta["families"], 0)
        for r in rows[2:]:
            self.assertFalse(r["text"].startswith("Retira dinero"))
            self.assertNotIn(key(r["text"]), {key(t) for t in EXTERNAL})
            self.assertEqual((r["split"], r["intent"], r["entities"], r["reviewed_by_human"]),
                             ("train", "OUT_OF_SCOPE", [], False))

    def test_full_pipeline_preserves_validation_and_owner_rows(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(frame_cycle, "ROOT", Path(tmp)):
            base, source, guards = frame_cycle.inputs()
            immutable = [r for r in source if r["split"] != "train" or r.get("reviewed_by_human")]
            for name, rows, delta in frame_cycle.stages(source, guards):
                self.assertEqual([r for r in rows if r["split"] != "train" or r.get("reviewed_by_human")],
                                 immutable, name)
                self.assertEqual(digest(encode([r for r in rows if r["split"] == "validation"])),
                                 base["validation_sha256"])
                self.assertGreater(delta["generated"], 0)
                self.assertEqual(len(rows), len({r["id"] for r in rows}))
                self.assertFalse({key(r["text"]) for r in rows[len(source):]} & {key(t) for t in guards})

    def test_invalid_bio_and_wrong_mutations_are_not_correct_frames(self):
        expected = [{"intent": "QUERY_EVENTS", "entities": []}] * 2
        observed = [{"intent": "QUERY_EVENTS", "entities": []},
                    {"intent": "CREATE_EVENT", "entities": [], "entity_source": "crf"}]
        counts = details(expected, observed)["by_operation"]["query"]
        self.assertEqual(counts["support"], 2)
        self.assertEqual(counts["exact_frames"], 0)
        self.assertEqual(counts["wrong_mutation_or_approval"], 1)
