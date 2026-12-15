from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from agenda_nlu.active_learning import read_state
from agenda_nlu.corpus5000 import BASE, HOLDOUT, load_frozen_holdout
from agenda_nlu.pilot import read_lines
from agenda_nlu.weak_pipeline import export


class Corpus5000HoldoutTest(unittest.TestCase):
    def test_export_keeps_assignments_and_read_state_rejects_holdout_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            report = export(directory)
            self.assertEqual(
                report["assignment_sha256"],
                "a57c144fdebfbef5505befda2901fa28f8556961e3ce87fa8c214f2bdbcc652d",
            )
            rows, index, weak = read_state(directory)
            holdout_ids = load_frozen_holdout(rows)
            self.assertEqual(len(holdout_ids), 502)
            training_ids = {item["id"] for item in read_lines(directory / "training.jsonl")}
            self.assertTrue(holdout_ids.isdisjoint(training_ids))

            source = directory/"weak.jsonl"
            body = source.read_bytes()
            source.write_bytes(body.replace(b'"eligible_single": true',b'"eligible_single": false',1))
            with self.assertRaisesRegex(ValueError, "Weak annotation"):
                read_state(directory)
            source.write_bytes(body)

            # Keep the local artifacts mutually consistent while moving a whole
            # connected group out of the independent evaluation partition.
            group = index[min(holdout_ids)]["group"]
            for key in holdout_ids:
                if index[key]["group"] == group:
                    index[key]["split"] = "train"
                    weak[key]["split"] = "train"
            partitions = json.dumps(index, sort_keys=True).encode("utf8")
            (directory / "partitions.json").write_bytes(partitions)
            report["assignment_sha256"] = sha256(partitions).hexdigest()
            (directory / "coverage.json").write_text(json.dumps(report), encoding="utf8")
            with (directory / "weak.jsonl").open("w", encoding="utf8") as stream:
                for item in weak.values():
                    stream.write(json.dumps(item) + "\n")

            with self.assertRaisesRegex(ValueError, "Partitions changed the frozen holdout"):
                read_state(directory)

    def test_manifest_detects_a_modified_id_list(self):
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            manifest = (BASE / "manifest.json").read_bytes()
            (directory / "manifest.json").write_bytes(manifest)
            data = (BASE / HOLDOUT).read_bytes()
            (directory / HOLDOUT).write_bytes(data + b"ML02-CAND-0001\n")
            with self.assertRaisesRegex(ValueError, "Frozen holdout manifest mismatch"):
                load_frozen_holdout({}, directory)
