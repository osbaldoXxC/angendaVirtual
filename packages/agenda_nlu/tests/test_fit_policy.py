from pathlib import Path
import unittest

from agenda_nlu.fit_policy import entity_name, recurrent_name, valid_entities, valid_recurrent


class PolicyTest(unittest.TestCase):
    def test_new_training_does_not_reuse_historical_models(self):
        sha = "b"*64
        legacy = "curated-"+sha[:16]
        current = recurrent_name(sha)
        fixed = recurrent_name(sha,Path(legacy))
        self.assertEqual(len({legacy,current,fixed}),3)
        for value in (legacy,current,fixed):
            self.assertTrue(valid_recurrent(value,sha))
            self.assertFalse(valid_recurrent(value,"c"*64))
            self.assertFalse(valid_recurrent("../"+value,sha))
        self.assertFalse(valid_recurrent(current+"-invalid",sha))
        self.assertNotEqual(entity_name(sha),"entities-"+sha[:16])
        self.assertTrue(valid_entities(entity_name(sha),sha))
        self.assertTrue(valid_entities("entities-"+sha[:16],sha))
        self.assertFalse(valid_entities(entity_name(sha),"a"*64))
