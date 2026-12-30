import json
import unittest
from copy import deepcopy

from agenda_nlu.colloquial_data import VERSION, expand
from agenda_nlu.curation import checked


class ColloquialDataTests(unittest.TestCase):
    def test_repair_excludes_human_and_validation_and_is_idempotent(self):
        date = "15 de junio de 2029"
        text = f"Actualiza visita al museo del {date}: ahora es virtual, enlace https://example.com/sala-135."
        start = text.index(date)
        weak = dict(id="weak", group="fixture", intent="UPDATE_EVENT", split="train", text=text,
                    reviewed_by_human=False, source="curated-es-v2/agreement",
                    entities=[dict(label="DATE", value=date, start=start, end=start + len(date))])
        rows = [weak, dict(weak, id="user", reviewed_by_human=True),
                dict(weak, id="valid", split="validation")]
        original = deepcopy(rows)
        output, summary = expand(rows, [])
        self.assertEqual(rows, original)
        self.assertEqual(summary["repaired"], 1)
        self.assertEqual(output[0]["entities"][0]["value"], "visita al museo")
        self.assertEqual(output[1:3], original[1:3])
        self.assertEqual(summary["generated"], len(output) - len(rows))
        for row in output:
            checked(row)
        again, repeat = expand(output, [])
        self.assertEqual(repeat["repaired"], 0)
        self.assertEqual(repeat["generated"], 0)
        self.assertEqual(again, output)
        json.dumps(summary)

    def test_guard_excludes_family_and_dialogue_requires_context(self):
        rows, summary = expand([], ["¿A qué hora tengo la revisión escolar?"])
        self.assertGreaterEqual(summary["skipped_families"], 1)
        self.assertFalse(any(r["text"].startswith("¿A qué hora tengo ") for r in rows))
        self.assertTrue(all(r["source"] == VERSION and r["split"] == "train"
                            and r["reviewed_by_human"] is False for r in rows))
        self.assertTrue(all(r.get("requires_context") for r in rows if r["intent"] == "PROVIDE_INFORMATION"))
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
