import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from agenda_nlu.coverage_expansion import ENTITIES, INTENTS, expand
from agenda_nlu.semantic_catalog import load_catalog


class CoverageExpansionTest(unittest.TestCase):
    def test_coverage_provenance_and_collision_guards(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            def write(name, data):
                path = root / name
                path.write_bytes(data.encode('utf-8'))
                return path
            training = json.dumps({'split':'train','intent':'CREATE_EVENT','entities':[]}) + '\n'
            train = write('train.jsonl', training)
            coverage = write('coverage.json', json.dumps({'training_sha256':hashlib.sha256(training.encode()).hexdigest(),
                                  'train_intents':{'CREATE_EVENT':1}, 'train_entities':{}}))
            rows = [{'id':str(i), 'text':'caso base ' + str(i)} for i in range(5000)]
            candidates = write('candidates.jsonl', ''.join(json.dumps(r)+'\n' for r in rows))
            assignments = {r['id']:{'group':'base-'+r['id'], 'text_sha256':hashlib.sha256(r['text'].encode()).hexdigest()} for r in rows}
            partitions = write('partitions.json', json.dumps(assignments))
            output, report = root/'augmentation.jsonl', root/'report.json'
            result = expand(coverage, train, partitions, candidates, output, report)
            self.assertFalse(result['combined_missing_intents'])
            self.assertFalse(result['combined_missing_entities'])
            synthetic = [json.loads(line) for line in output.read_text(encoding='utf-8').splitlines()]
            self.assertTrue(all(r['split']=='train' and r['reviewed_by_human'] is False for r in synthetic))
            self.assertTrue(all(r['text'][e['start']:e['end']] == e['value'] for r in synthetic for e in r['entities']))
            self.assertTrue({r['group'] for r in synthetic}.isdisjoint(v['group'] for v in assignments.values()))
            self.assertEqual(len({r['text'] for r in synthetic}), len(synthetic))
            train.write_text(training + ' ', encoding='utf-8')
            with self.assertRaises(ValueError):
                expand(coverage, train, partitions, candidates, output, report)

    def test_catalog_matches_templates(self):
        catalog = load_catalog()
        self.assertEqual(set(INTENTS), set(catalog['intents']))
        self.assertEqual(set(ENTITIES), set(catalog['entities']))


if __name__ == '__main__':
    unittest.main()
