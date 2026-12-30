import unittest

from agenda_nlu.context_experiment import evaluate
from agenda_nlu.crf_inference import with_crf_entities


class FrameMetricsTest(unittest.TestCase):
    def test_invalid_empty_prediction_never_counts_as_correct(self):
        row = dict(text="Crea", intent="CREATE_EVENT", entities=[])
        def predict(_):
            return dict(intent="CREATE_EVENT",entities=[])
        _, result = evaluate([row], predict)
        self.assertEqual(result["counts"], {"invalid_bio_abstention":1})
        self.assertEqual(result["metrics"]["exact_frames"],0)
        self.assertEqual(result["metrics"]["exact_entities"],0)

    def test_unknown_profile_and_spurious_spans_fail_closed(self):
        with self.assertRaises(ValueError):
            with_crf_entities("Agenda",{},b"",{},profile="unknown")
        rejection = dict(intent="OUT_OF_SCOPE",entities=[dict(label="DATE")])
        self.assertEqual(with_crf_entities("Compra",rejection,b"",{})["entities"],[])
        row = dict(text="📅 Crea",intent="CREATE_EVENT",entities=[])
        for intent, literal in (("CREATE_EVENT","Crea"),("OUT_OF_SCOPE","📅")):
            with self.assertRaises(ValueError):
                evaluate([row],lambda _:dict(intent=intent,entity_source="crf",
                         entities=[dict(label="EVENT_TITLE",text=literal,start=0,end=1)]))
