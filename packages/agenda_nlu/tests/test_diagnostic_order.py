import json
import os
import subprocess
import sys
import unittest


class DiagnosticOrderTest(unittest.TestCase):
    def test_entity_diagnostics_serialize_identically_across_hash_seeds(self):
        script = """
import json
from agenda_nlu.context_experiment import evaluate
from agenda_nlu.frame_evaluation import details

text = "a b c d e"
def entity(label, start):
    return {"label": label, "start": start, "end": start + 1, "text": text[start]}

row = {"text": text, "intent": "CREATE_EVENT",
       "entities": [entity("DATE", 0), entity("EVENT_TITLE", 2), entity("TIME", 4)]}
prediction = {"intent": "CREATE_EVENT", "entity_source": "crf",
              "entities": [entity("DATE", 0), entity("LOCATION", 6), entity("DURATION", 8)]}
frames = details([row], [prediction])
_, entities = evaluate([row], lambda _: prediction)
print(json.dumps({"by_entity": frames["by_entity"], "missing": entities["missing"],
                  "additional": entities["additional"]}))
"""
        serialized = []
        for seed in ("1", "2", "3"):
            result = subprocess.run(
                [sys.executable, "-B", "-c", script],
                env={**os.environ, "PYTHONHASHSEED": seed},
                capture_output=True, check=True, timeout=30,
            )
            serialized.append(result.stdout)

        baseline = json.loads(serialized[0])
        self.assertEqual(baseline["by_entity"], {
            "DATE": {"expected": 1, "predicted": 1, "correct": 1},
            "DURATION": {"predicted": 1},
            "EVENT_TITLE": {"expected": 1},
            "LOCATION": {"predicted": 1},
            "TIME": {"expected": 1},
        })
        self.assertEqual(baseline["missing"], {"EVENT_TITLE": 1, "TIME": 1})
        self.assertEqual(baseline["additional"], {"DURATION": 1, "LOCATION": 1})
        for key in baseline:
            with self.subTest(aggregate=key):
                self.assertEqual(
                    [json.dumps(json.loads(output)[key]) for output in serialized[1:]],
                    [json.dumps(baseline[key])] * 2,
                )
