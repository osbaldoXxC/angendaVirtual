from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from agenda_nlu import colloquial_refit as refit
from agenda_nlu.curation import encode
from agenda_nlu.pilot import digest


class ColloquialRefitTest(unittest.TestCase):
    def test_refit_uses_train_only_and_validation_for_reporting(self):
        rows = [{'text': 'fictional train', 'split': 'train'},
                {'text': 'fictional validation', 'split': 'validation'}]
        sha = digest(encode(rows))
        parsed = [SimpleNamespace(id='training', split='train'),
                  SimpleNamespace(id='validation', split='validation')]
        calls = []

        def fit(identity, train, valid, names, tags):
            calls.append((identity, train, valid))
            return {'identity': identity, 'metrics': {'exact_frames': 0}, 'directory': 'synthetic'}

        with TemporaryDirectory() as tmp, patch.object(refit, 'LAB', Path(tmp)), \
                patch.object(refit, 'verify_sweep', return_value='verified'), \
                patch.object(refit, 'datasets', return_value=({}, {}, rows, {}, [])), \
                patch.object(refit, 'candidate_path', return_value=Path('candidate')), \
                patch.object(refit, 'checked_cycle', return_value={
                    'dataset': {'sha256': sha}, 'models': {'mean': {'input_sha256': sha}}}), \
                patch.object(refit, 'development', return_value=parsed), \
                patch.object(refit, 'prepare', return_value=(SimpleNamespace(vocabulary=['<pad>', '<unk>']),
                             (), ('QUERY_EVENTS',), {'O': 0}, ['train encoding', 'validation encoding'])), \
                patch.object(refit, 'batches', side_effect=lambda data, names: data), \
                patch.object(refit, 'fit_one', side_effect=fit):
            report = refit.refit()
            self.assertEqual([call[0]['seed'] for call in calls], list(refit.SEEDS))
            for identity, train, valid in calls:
                self.assertEqual(train, ['train encoding'])
                self.assertEqual(valid, ['validation encoding'])
                self.assertEqual(identity['architecture'], 'bigru')
                self.assertEqual(identity['config']['dropout'], .1)
            self.assertEqual(report['dataset_sha256'], sha)
            self.assertTrue(report['validation_report_only'])
            self.assertFalse(report['test_evaluated'])
            self.assertFalse(report['holdout_evaluated'])
            self.assertEqual(refit.read(Path(tmp) / 'refit.json'), report)
            self.assertEqual(refit.refit(), report)


if __name__ == '__main__':
    unittest.main()
