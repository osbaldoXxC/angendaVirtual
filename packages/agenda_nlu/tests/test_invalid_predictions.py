from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.subword_experiment import evaluate_frames


class InvalidPredictionsTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        artifact = b'fixture CRF'
        (self.directory / 'entities.crfsuite').write_bytes(artifact)
        (self.directory / 'hybrid.json').write_text(
            json.dumps({'crf_sha256': sha256(artifact).hexdigest()}), encoding='utf8'
        )
        (self.directory / 'metadata.json').write_text(
            json.dumps({'tags': {'O': 0, 'B-DATE': 1, 'I-DATE': 2}}), encoding='utf8'
        )
        self.tagger = Mock()
        patcher = patch('pycrfsuite.Tagger', return_value=self.tagger)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_invalid_sequences_abstain_and_never_count_as_exact(self):
        intent = 'QUERY_EVENTS'
        rows = [
            SimpleNamespace(text='lunes', intent=intent, spans=[EntitySpan(0, 5, 'DATE')]),
            SimpleNamespace(text='lunes tarde', intent=intent, spans=[EntitySpan(0, 5, 'DATE')]),
            SimpleNamespace(text='consulta', intent=intent, spans=[]),
        ]
        self.tagger.tag.side_effect = [('B-DATE',), ('I-DATE', 'O'), ('I-DATE',)]

        metrics = evaluate_frames(self.directory, rows, [intent] * len(rows))

        self.assertEqual(metrics, {
            'intent_correct': 3,
            'exact_entities': 1,
            'exact_frames': 1,
            'frame_accuracy': 1 / 3,
            'entity_micro_f1': 2 / 3,
            'invalid_bio_predictions': 2,
        })
        self.tagger.close.assert_called_once_with()

    def test_valid_sequences_keep_the_previous_metric_keys(self):
        row = SimpleNamespace(text='consulta', intent='QUERY_EVENTS', spans=[])
        self.tagger.tag.return_value = ('O',)

        self.assertEqual(evaluate_frames(self.directory, [row], [row.intent]), {
            'intent_correct': 1,
            'exact_entities': 1,
            'exact_frames': 1,
            'frame_accuracy': 1.0,
            'entity_micro_f1': None,
        })

    def test_prediction_errors_propagate_and_close_the_tagger(self):
        row = SimpleNamespace(text='consulta', intent='QUERY_EVENTS', spans=[])
        self.tagger.tag.side_effect = ValueError('model failure')

        with self.assertRaisesRegex(ValueError, 'model failure'):
            evaluate_frames(self.directory, [row], [row.intent])

        self.tagger.close.assert_called_once_with()
