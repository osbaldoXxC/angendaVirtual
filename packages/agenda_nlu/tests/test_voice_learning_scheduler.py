import json
import tempfile
import time
import unittest
from pathlib import Path

from agenda_nlu.voice_learning import FAMILIES
from agenda_nlu.voice_learning_scheduler import read_snapshot, run_once


class SchedulerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.source = self.root / "fixture.json"
        self.checkpoint = self.root / "checkpoint.json"
        self.snapshot = {"version": "a" * 64, "expiresAt": int(time.time() * 1000) + 60000,
                         "categories": dict.fromkeys(FAMILIES, 0)}
        self.snapshot["categories"]["morning"] = 2
        self.write()
        self.calls = []

    def write(self):
        self.source.write_text(json.dumps(self.snapshot), encoding="utf-8")

    def trainer(self, counts, output):
        self.calls.append(counts)
        (output / "candidate.pt").write_bytes(b"synthetic fixture")
        return {"active": False, "promotion": {"eligible": False}}

    def run_cycle(self, **kwargs):
        return run_once(self.source, self.checkpoint, threshold=3, trainer=self.trainer, **kwargs)

    def test_threshold_resume_and_force(self):
        self.assertEqual(self.run_cycle(), "insufficient")
        self.assertEqual(self.run_cycle(force=True), "evaluated_discarded")
        self.assertEqual(self.run_cycle(), "insufficient")
        self.snapshot["version"] = "b" * 64
        self.snapshot["categories"]["morning"] = 5
        self.write()
        self.assertEqual(self.run_cycle(), "evaluated_discarded")
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["checkpoint.json", "fixture.json"])
        self.assertEqual(json.loads(self.checkpoint.read_text())["categories"]["morning"], 5)

    def test_mutation_during_training_never_commits(self):
        def invalidate(counts, output):
            self.snapshot["version"] = "b" * 64
            self.write()
            (output / "candidate.pt").write_text("candidate")
            return {"active": False, "promotion": {"eligible": False}}
        self.assertEqual(run_once(self.source, self.checkpoint, threshold=1, trainer=invalidate), "invalidated")
        self.assertFalse(self.checkpoint.exists())
        self.assertEqual([p.name for p in self.root.iterdir()], ["fixture.json"])

    def test_reject_unsafe_report_and_invalid_inputs(self):
        self.assertEqual(run_once(self.source, self.checkpoint, threshold=1,
                                  trainer=lambda *_: {"active": True}), "rejected")
        self.assertFalse(self.checkpoint.exists())
        self.snapshot["categories"]["text"] = "secret"
        self.write()
        with self.assertRaises(ValueError):
            read_snapshot(self.source)
        self.snapshot["categories"].pop("text")
        self.snapshot["expiresAt"] = 1
        self.write()
        with self.assertRaises(ValueError):
            read_snapshot(self.source)

    def test_corrupt_checkpoint_and_decrement_fail_closed(self):
        self.checkpoint.write_text("{}")
        with self.assertRaises(ValueError):
            self.run_cycle(force=True)
        self.checkpoint.unlink()
        self.run_cycle(force=True)
        self.snapshot["version"] = "b" * 64
        self.snapshot["categories"]["morning"] = 1
        self.write()
        self.assertEqual(self.run_cycle(force=True), "invalidated")
