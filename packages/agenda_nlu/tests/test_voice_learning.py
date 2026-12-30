from dataclasses import replace
import tempfile
import unittest
from pathlib import Path

from agenda_nlu.voice_learning import examples, evaluate, synthetic_holdout, synthetic_training_example, FAMILIES, SEEDS
from agenda_nlu.voice_learning_lab import LabVersions, Measurement, compare


class VoiceLearningTest(unittest.TestCase):
    def setUp(self):
        self.empty = dict.fromkeys(FAMILIES, 0)
        self.signal = dict(self.empty, morning=1)

    def test_strict_aggregate_only(self):
        for wrong in (None, {}, self.empty, dict(self.signal, text="ficticio"),
                      dict(self.signal, morning=True), dict(self.signal, phone=1.5),
                      dict(self.signal, phone=-1), dict(self.signal, phone=101)):
            with self.assertRaises(ValueError):
                examples(wrong)

    def test_repeated_correction_expands_only_training_and_is_bounded(self):
        train, validation = examples(self.signal)
        more, same = examples(dict(self.signal, morning=3))
        self.assertEqual(validation, same)
        self.assertLess(len(train), len(more))
        self.assertEqual(examples(dict(self.signal, morning=100)), examples(dict(self.signal, morning=20)))
        self.assertFalse({x for x, _ in more} & {x for x, _ in validation})
        self.assertEqual({y for _, y in validation}, set(range(len(FAMILIES))))

    def test_pinned_fixture_and_tamper_rejection(self):
        rows = synthetic_holdout()
        self.assertEqual(synthetic_training_example(), ("A eme", 0))
        self.assertEqual(len(rows), 3)
        self.assertEqual({label for _, label in rows}, {0, 2})
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "fixture.jsonl"
            bad.write_text('{"origen":"sintetico"}\n', encoding="utf-8")
            with self.assertRaises(ValueError):
                synthetic_holdout(bad)

    def test_candidate_is_isolated_and_validation_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "candidate"
            report = evaluate(self.signal, output)
            self.assertFalse(report["active"])
            self.assertFalse(report["promotion"]["eligible"])
            self.assertEqual(report["examination_size"], 3)
            self.assertEqual(tuple(row["seed"] for row in report["runs"]), SEEDS)
            self.assertEqual([p.name for p in output.iterdir()], ["reply-candidate-v2.pt"])
            self.assertGreater(report["validation_size"], 0)
            self.assertTrue(all(row["validation_correct"] <= report["validation_size"]
                                for row in report["runs"]))


class LabVersionsTest(unittest.TestCase):
    def setUp(self):
        self.active = Measurement("a" * 64, (("a", 5), ("b", 5)),
                                  (("a", .5), ("b", .5)), .5, .8, .8, .1, 0, 0)
        self.better = replace(self.active, class_f1=(("a", .6), ("b", .6)), macro_f1=.6)
        self.lab = LabVersions("lab-old")

    def promote(self, result, **kwargs):
        return self.lab.promote("lab-new", self.active, result, expected_active="lab-old",
                                min_support=5, min_improvement=.05, **kwargs)

    def test_promotion_pin_recovery_and_stale_result(self):
        self.assertEqual(self.lab.pin("call-first"), "lab-old")
        self.assertEqual(self.promote(self.better), "eligible")
        self.assertEqual(self.lab.pin("call-first"), "lab-old")
        self.assertEqual(self.lab.pin("call-second"), "lab-new")
        self.assertEqual(self.promote(self.better), "stale_active")
        self.assertTrue(self.lab.recover(regression_detected=True))
        self.assertEqual(self.lab.pin("call-third"), "lab-old")
        self.assertEqual(self.lab.pin("call-second"), "lab-new")
        self.assertFalse(self.lab.recover(regression_detected=True))
        self.assertEqual(self.lab.snapshot()[0:2], ("lab-old", None))

    def test_fail_closed(self):
        for candidate, reason in (
            (replace(self.better, unauthorized_writes=1), "safety_failure"),
            (replace(self.better, false_confirmations=1), "safety_failure"),
            (self.active, "objective_not_improved"),
            (replace(self.better, field_accuracy=.7), "critical_metric_regression"),
            (replace(self.better, action_accuracy=.7), "critical_metric_regression"),
            (replace(self.better, unnecessary_clarification=.2), "critical_metric_regression"),
            (replace(self.better, class_f1=(("a", .4), ("b", .8))), "critical_metric_regression"),
            (replace(self.better, dataset="b" * 64), "different_evaluation_set"),
            (replace(self.better, macro_f1=float("nan")), "invalid_measurement"),
        ):
            self.assertEqual(self.promote(candidate), reason)
            self.assertEqual(self.lab.snapshot()[0], "lab-old")
        self.assertEqual(compare(self.active, self.better, 6, .05), "insufficient_class_support")
        with self.assertRaises(ValueError):
            LabVersions("production")
