import json
import unittest
from copy import deepcopy

from agenda_nlu.frame_availability import extend_availability


def example(identity, text, split="train", human=False):
    return dict(id=identity, group=identity, text=text, split=split, intent="CHECK_AVAILABILITY",
                source="synthetic-family-repair-es-v1", reviewed_by_human=human, entities=[])


class AvailabilityTests(unittest.TestCase):
    def test_weak_literal_only_and_no_mutation(self):
        text = "Revisa si estoy disponible para mañana"
        rows = [example("a", text), example("b", text, human=True),
                example("c", text, split="validation"),
                example("d", "Revisa si no estoy disponible para mañana"),
                example("e", "Revisa si estoy libre para mañana")]
        original = deepcopy(rows)
        result, summary = extend_availability(rows, [])
        self.assertEqual(rows, original)
        self.assertEqual(result[1:5], original[1:5])
        self.assertEqual(result[0]["entities"][0]["value"], "disponible")
        self.assertEqual(summary["repaired"], 1)
        self.assertIn("prior_entities_sha256", result[0]["availability_repair"])
        json.dumps(summary)

    def test_family_collision_and_generated_span_alignment(self):
        rows = [example("a", "Otra consulta"), example("b", "Consulta distinta", split="validation")]
        result, summary = extend_availability(rows, ["Comprueba si estoy disponible el lunes a las 08:15"])
        self.assertGreaterEqual(summary["skipped_families"], 1)
        self.assertFalse(any(r["text"].startswith("Comprueba si estoy") for r in result[2:]))
        self.assertTrue(result[2:])
        for r in result[2:]:
            self.assertEqual(r["split"], "train")
            self.assertIs(r["reviewed_by_human"], False)
            for e in r["entities"]:
                self.assertEqual(r["text"][e["start"]:e["end"]], e["value"])


if __name__ == "__main__":
    unittest.main()
