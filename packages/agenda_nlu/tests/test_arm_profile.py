"""Focused integrity and comparison checks for the development profiler."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

from agenda_nlu import arm_profile as profile
from agenda_nlu.curation import encode


class ArmProfileTests(unittest.TestCase):
    def test_verified_rejects_modified_artifact(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "model.onnx"
            path.write_bytes(b"modified")
            with self.assertRaisesRegex(ValueError, "Hash mismatch"):
                profile.verified(path, profile.sha(b"original"))

    def test_validation_rejects_unexpected_partition(self):
        rows = [{"split": "validation", "text": str(i)} for i in range(139)]
        all_rows = [{"split": "train", "text": "train"}, *rows]
        with TemporaryDirectory() as directory:
            path = Path(directory) / "development.jsonl"
            path.write_text("".join(json.dumps(row) + "\n" for row in all_rows), encoding="utf-8")
            input_hash = profile.sha(path.read_bytes())
            self.assertEqual(len(profile.validation_rows(path, input_hash, profile.sha(encode(rows)))), 139)
            with self.assertRaisesRegex(ValueError, "validation partition"):
                profile.validation_rows(path, input_hash, profile.sha(b"wrong"))
            with self.assertRaisesRegex(ValueError, "Hash mismatch"):
                profile.validation_rows(path, profile.sha(b"wrong"), profile.sha(encode(rows)))
            path.write_text(path.read_text(encoding="utf-8") + json.dumps({"split": "test"}) + "\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "splits"):
                profile.validation_rows(path, profile.sha(path.read_bytes()), profile.sha(encode(rows)))

    def test_measure_counts_changed_intents(self):
        class Session:
            def run(self, _, inputs):
                return [inputs["tfidf"]]

        with patch.object(profile, "session", return_value=Session()), \
                patch.object(profile, "peak_rss_bytes", return_value=1):
            vectors = [np.array([[0., 1.]], dtype=np.float32)]
            result, _ = profile.measure(b"graph", vectors, [np.array([[1., 0.]], dtype=np.float32)])
        self.assertEqual(result["parity_vs_fp32"]["changed_intents"], 1)
        self.assertEqual(result["parity_vs_fp32"]["max_abs_logit_error"], 1.)

    def test_reports_are_separate_by_architecture(self):
        self.assertEqual(profile.report_path("aarch64").name, "EVIDENCIA-PERFIL-CPU-ARM64.json")
        self.assertEqual(profile.report_path("AMD64").name, "EVIDENCIA-PERFIL-CPU-AMD64.json")
        with self.assertRaisesRegex(ValueError, "Unsupported process architecture"):
            profile.report_path("unknown")


if __name__ == "__main__":
    unittest.main()
