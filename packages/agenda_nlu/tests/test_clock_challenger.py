import unittest
from unittest.mock import patch
from agenda_nlu.clock_challenger import DIAGNOSTICS, guard_diagnostics, challenger


class ClockChallengerTests(unittest.TestCase):
    def test_guard_rejects_overlap_and_accepts_distinct(self):
        guard_diagnostics([], {})
        with self.assertRaises(ValueError):
            guard_diagnostics([dict(text=DIAGNOSTICS[0][0])], {})

    def test_replaces_only_creation_decoder(self):
        def original(_, text):
            return dict(status='experimental_candidate', intent=text, entities=[])
        models = {'creation': ('folder', original), 'primary': ('other', original), 'secondary': ('secondary', original)}
        with patch('agenda_nlu.clock_challenger.strategy', side_effect=lambda m, literal: m):
            with patch('agenda_nlu.clock_challenger.with_crf_entities', return_value={'intent':'CREATE_EVENT'}) as crf:
                modified = challenger(models, b'crf')
                self.assertIs(modified['primary'], models['primary'])
                self.assertEqual(modified['creation'][1]('folder', 'QUERY_EVENTS')['intent'], 'QUERY_EVENTS')
                self.assertEqual(modified['creation'][1]('folder', 'CREATE_EVENT')['intent'], 'CREATE_EVENT')
                crf.assert_called_once()
