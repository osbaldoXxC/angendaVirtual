import copy
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from agenda_nlu.auto_pipeline import read
from agenda_nlu.frame_quantization import optimize
from agenda_nlu.pilot import read_lines

ROOT = Path(__file__).resolve().parents[3] / "ml" / "artifacts" / "frame-cycles"
MODEL = "subword-2918197d3d329b7b"
DATA = "development-53b1a8c1d214496b.jsonl"


@unittest.skipUnless((ROOT / MODEL / "report.json").exists(), "local experiment artifacts unavailable")
class FrameQuantizationTest(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.model = read(ROOT / MODEL / "report.json")
        for name in (MODEL, self.model["crf_directory"]):
            shutil.copytree(ROOT / name, self.root / name)
        shutil.copy2(ROOT / DATA, self.root / DATA)
        self.validation = [row for row in read_lines(self.root / DATA) if row["split"] == "validation"]

    def tearDown(self):
        self.tmp.cleanup()

    def test_validation_and_source_tampering_are_rejected(self):
        with self.assertRaises(ValueError):
            optimize(self.root, self.model, self.validation[:-1])
        (self.root / MODEL / "intent.onnx").write_bytes(b"tampered")
        with self.assertRaises(ValueError):
            optimize(self.root, self.model, self.validation)
        self.assertEqual(sorted(p.name for p in self.root.iterdir()),
                         sorted([MODEL, self.model["crf_directory"], DATA]))

    def test_verified_output_or_recorded_failures(self):
        before = copy.deepcopy(self.model)
        derived, evidence = optimize(self.root, self.model, self.validation)
        self.assertEqual(self.model, before)
        self.assertGreater(len(evidence["attempts"]), 0)
        if derived is None:
            self.assertTrue(all(item["result"] == "FAIL" for item in evidence["attempts"]))
            self.assertEqual(len(list(self.root.glob("subword-*"))), 1)
        else:
            self.assertEqual(evidence["attempts"][-1]["result"], "PASS")
            self.assertEqual(derived["exports"]["intent.int8.onnx"]["changed_intents"], 0)
            self.assertEqual(read(self.root / derived["directory"] / "report.json"), derived)
            again, _ = optimize(self.root, self.model, self.validation)
            self.assertEqual(derived, again)


if __name__ == "__main__":
    unittest.main()
