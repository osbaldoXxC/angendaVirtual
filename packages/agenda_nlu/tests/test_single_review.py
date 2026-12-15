import json
import tempfile
import unittest
from pathlib import Path
from agenda_nlu.grouped_split import SplitConfig
from agenda_nlu.pilot import digest, read_review
from agenda_nlu.pilot_cli import guide_version
from agenda_nlu.pilot_consensus import prepare_reviewed
from agenda_nlu.semantic_catalog import load_catalog


class SingleReviewTest(unittest.TestCase):
    def setUp(self):
        self.catalog = load_catalog()
        self.rows = {key: {'text': 'Buscar cita ' + key} for key in ('x', 'y', 'z', 'w')}
        self.groups = {key: {'template_family': 'f' + key, 'speaker': 's' + key} for key in self.rows}
        row = dict(id='x', text_sha256=digest(b'Buscar cita'), guide_version=guide_version(self.catalog),
                   reviewer_id='titular', evidence_reference='evidencia', recorded_at='2027-01-01T00:00:00+00:00',
                   flags=['multiple'], intents=['QUERY_EVENTS', 'QUERY_EVENTS'], entities=[])
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'review.jsonl'
            items = [dict(row, id=key, text_sha256=digest(data['text'].encode())) for key, data in self.rows.items()]
            path.write_text(''.join(json.dumps(item) + '\n' for item in items), encoding='utf-8')
            self.review = read_review(path, self.rows, self.catalog, guide_version(self.catalog))
        self.config = SplitConfig('seed', 7, 1, 1, 1)

    def test_one_authenticated_review_preserves_actions_and_flags(self):
        evidence = []
        result = prepare_reviewed(self.rows, self.catalog, self.review, self.groups, self.config,
                                  verify_evidence=lambda record, fingerprint: evidence.append((record, fingerprint)) or True)
        self.assertEqual(result.actions['x'], ('QUERY_EVENTS', 'QUERY_EVENTS'))
        self.assertEqual(result.flags['x'], ('multiple',))
        self.assertIn('x', result.needs_separate_evaluation)
        self.assertEqual(result.dataset.annotations['x'].consensus_fingerprint, evidence[0][1])
        self.assertEqual(len(evidence), 4)

    def test_rejects_tampering_or_failed_evidence(self):
        with self.assertRaises(ValueError):
            prepare_reviewed(dict(self.rows, x={'text': 'Otro'}), self.catalog, self.review, self.groups, self.config, verify_evidence=lambda *_: True)
        with self.assertRaises(ValueError):
            prepare_reviewed(self.rows, self.catalog, self.review, self.groups, self.config, verify_evidence=lambda *_: False)
        self.review[1]['x']['intents'][0] = 'CREATE_EVENT'
        with self.assertRaises(ValueError):
            prepare_reviewed(self.rows, self.catalog, self.review, self.groups, self.config, verify_evidence=lambda *_: True)


if __name__ == '__main__':
    unittest.main()
