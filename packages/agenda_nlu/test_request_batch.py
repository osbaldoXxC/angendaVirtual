import unittest
from datetime import datetime, timezone
from agenda_nlu.instruction_batch import InstructionInput
from agenda_nlu.request_batch import RequestInput, prepare_request_batch
from agenda_nlu.temporal_dialogue import TemporalScope

SCOPE = TemporalScope(*('00000000-0000-0000-0000-000000000001',) * 4)
NOW = datetime(2027, 1, 1, tzinfo=timezone.utc)


class RequestBatchTest(unittest.TestCase):
    def test_order_and_independent_dialogue(self):
        requests = (RequestInput(InstructionInput(0, 4, 'MUTATION'), 'CANCEL_EVENT', {}),
                    RequestInput(InstructionInput(6, 8, 'DIALOGUE'), 'CONFIRM_ACTION', {}),
                    RequestInput(InstructionInput(10, 15, 'QUERY'), 'QUERY_EVENTS', {}))
        result = prepare_request_batch('cita; sí; busca', SCOPE, requests, NOW, segmentation_unambiguous=True)
        self.assertEqual(result.status, 'prepared')
        self.assertEqual([x.ordinal for x in result.steps], [0, 1, 2])
        self.assertEqual([x.preparation.status for x in result.steps],
                         ['missing_information', 'clarification_required', 'ready'])

    def test_limit_and_classification_mismatch(self):
        requests = tuple(RequestInput(InstructionInput(i * 2, i * 2 + 1, 'QUERY'), 'QUERY_EVENTS', {}) for i in range(6))
        result = prepare_request_batch('a b c d e f', SCOPE, requests, NOW, segmentation_unambiguous=True)
        self.assertEqual(result.status, 'split_required')
        self.assertFalse(result.steps)
        mismatch = (RequestInput(InstructionInput(0, 1, 'QUERY'), 'CANCEL_EVENT', {}),)
        self.assertEqual(prepare_request_batch('a', SCOPE, mismatch, NOW, segmentation_unambiguous=True).status, 'invalid')


if __name__ == '__main__':
    unittest.main()
