import unittest
from agenda_nlu.clock_comparison import control_result


class ClockComparisonTests(unittest.TestCase):
    def test_mismatch_blocks_training_and_evaluation(self):
        result = control_result('a'*64, 'b'*64)
        self.assertEqual(result['status'], 'BLOCKED')
        self.assertFalse(result['comparable'])
        self.assertFalse(result['candidate_trained'])
        self.assertFalse(result['evaluated'])
        self.assertFalse(result['promoted'])

    def test_matching_control_is_not_promotion(self):
        result = control_result('a'*64, 'a'*64)
        self.assertTrue(result['comparable'])
        self.assertFalse(result['candidate_trained'])
        self.assertFalse(result['promoted'])
