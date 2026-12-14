import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from agenda_nlu.frame_data import extend_dialogue, prepare, refine_frames
from agenda_nlu.weak_training import load_records


def row(identity, split, text, *, human=False):
    return dict(id=identity, group=identity, split=split, text=text, intent="CREATE_EVENT",
                entities=[], source="fixture", reviewed_by_human=human)


class FrameDataTests(unittest.TestCase):
    def test_repair_is_train_only_and_preserves_human_and_validation(self):
        text = "Quiero una cita titulada Revisión de inventario en la bodega."
        rows = [row("weak", "train", text), row("human", "train", text, human=True),
                row("validation", "validation", "crea una cita de prueba")]
        original = deepcopy(rows)
        result, summary = prepare(rows, [])
        self.assertEqual(rows, original)
        self.assertEqual(result[1:3], original[1:3])
        self.assertEqual(result[0]["entities"][0]["value"], "Revisión de inventario")
        self.assertTrue(result[0]["frame_data_repair"]["prior_entities_sha256"])
        self.assertEqual(summary["repaired"], 1)
        json.dumps(summary)

    def test_protected_template_blocks_whole_family_and_rows_load(self):
        rows = [row("a", "train", "crea una cita de prueba"),
                row("b", "validation", "anota una cita distinta")]
        result, summary = prepare(rows, ["cancela la consulta reservada"])
        self.assertGreaterEqual(summary["skipped_families"], 1)
        self.assertFalse(any(r["source"] == "frame-data-es-v1" and r["intent"] == "CANCEL_EVENT" for r in result))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "development.jsonl"
            path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in result), encoding="utf8")
            loaded, _ = load_records(path, development_only=True)
        self.assertEqual(len(loaded), len(result))
        self.assertTrue(all(r["reviewed_by_human"] is False for r in result[2:]))


    def test_dialogue_extension_keeps_input_and_blocks_protected_family(self):
        rows = [row("a", "train", "crea una cita de prueba"),
                row("b", "validation", "anota una cita distinta")]
        original = deepcopy(rows)
        result, summary = extend_dialogue(rows, ["El horario pendiente corresponde a las 03:30."])
        self.assertEqual(rows, original)
        self.assertEqual(result[:2], original)
        self.assertGreaterEqual(summary["skipped_dialogue_families"], 1)
        self.assertFalse(any(r["text"].startswith("El horario pendiente corresponde") for r in result[2:]))
        self.assertTrue(any(r["intent"] == "PROVIDE_INFORMATION" for r in result[2:]))
        self.assertTrue(any(r["intent"] == "OUT_OF_SCOPE" and not r["entities"] for r in result[2:]))
        self.assertTrue(all(r["split"] == "train" and r["reviewed_by_human"] is False for r in result[2:]))
        self.assertTrue(all(r.get("requires_context") is True for r in result[2:] if r["source"] == "frame-dialogue-es-v1"))
        json.dumps(summary)


    def test_refinement_repairs_only_weak_original_and_respects_guards(self):
        text = "Crea una cita sin hora llamada Revisión de archivos, en la oficina."
        weak = row("weak", "train", text)
        weak["source"] = "curated-es-v2/agreement"
        human = dict(weak, id="human", group="human", reviewed_by_human=True)
        valid = dict(weak, id="valid", group="valid", split="validation")
        rows = [weak, human, valid]
        original = deepcopy(rows)
        result, summary = refine_frames(rows, ["Sería a las 03:30."])
        self.assertEqual(rows, original)
        self.assertEqual(result[1:3], original[1:3])
        self.assertEqual(result[0]["entities"][0]["value"], "Revisión de archivos")
        self.assertEqual(summary["repaired"], 1)
        self.assertGreaterEqual(summary["skipped_families"], 1)
        self.assertTrue(any(r.get("requires_context") and r["intent"] == "PROVIDE_INFORMATION" for r in result[3:]))
        self.assertFalse(any(r["text"] == "La hora es 03:30" for r in result[3:]))


if __name__ == "__main__":
    unittest.main()
