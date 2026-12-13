from unittest import TestCase
from unittest.mock import Mock

from agenda_nlu.blind_evaluation import measure


class BlindTest(TestCase):
    def test_partial_coverage_and_critical_errors(self):
        entity = dict(start=0,end=3,label="EVENT_TITLE")
        item = dict(reviewed_by_human=True, split="holdout", flags=[],
                    intents=["DELETE_EVENT"], context={"mode":"standalone"}, entities=[entity])
        predictor = Mock(return_value=dict(status="experimental_candidate",intent="SHARE_EVENT",entities=[]))
        metrics = measure([("uno",item),("dos",dict(item,flags=["negative"])),
                           ("tres",dict(item,intents=["CREATE_EVENT","UPDATE_EVENT"]))],predictor)
        predictor.assert_called_once_with("uno")
        self.assertEqual(metrics["accuracy"],0.)
        self.assertEqual(metrics["exact_entity_f1"],0.)
        for key in ("critical_misses","critical_false_predictions","entity_missed"):
            self.assertEqual(metrics["counts"][key],1)
        self.assertEqual(metrics["excluded"],{"special":1,"sequence":1})
        for bad in (dict(item,split="train"),dict(item,reviewed_by_human=False)):
            with self.assertRaises(ValueError):
                measure([("uno",bad)],predictor)

    def test_no_invented_metrics(self):
        self.assertIsNone(measure([],None)["accuracy"])
        self.assertIsNone(measure([],None)["exact_entity_f1"])
