import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import torch
from agenda_nlu.owner_fit import run


class OwnerFitTest(unittest.TestCase):
    def test_versioned_idempotent_train_validation_only(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base/'report.json').write_text(json.dumps({'selected_configuration':'bigru_drop01','selected_seed':101}), encoding='utf-8')
            rows = [dict(id='a',text='cita mañana',group='g1',intent='CREATE_EVENT',entities=[],split='train',source='owner/fake'),
                    dict(id='b',text='cita martes',group='g2',intent='CREATE_EVENT',entities=[],split='validation',source='weak'),
                    dict(id='c',text='no usar',group='g3',intent='CREATE_EVENT',entities=[],split='test',source='weak'),
                    dict(id='d',text='tampoco usar',group='g4',intent='CREATE_EVENT',entities=[],split='holdout',source='weak')]
            source = base/'development-test.jsonl'
            source.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8')
            calls = []
            def fit(seed, architecture, dropout, train, val, names, tags):
                calls.append(([r[0].id for r in train], [r[0].id for r in val]))
                return object(), 1, 0.3
            def evaluate(model, validation, names, tags):
                return {'count':len(validation)}, torch.zeros((len(validation),len(names))), torch.zeros(len(validation),dtype=torch.long), None
            def write(path, model, tokenizer, chars, names, tags, architecture, temperature):
                (path/'metadata.json').write_text('{}',encoding='utf-8')
                (path/'tensors.npz').write_bytes(b'fixture')
            with patch('agenda_nlu.owner_fit.w.fit', side_effect=fit), patch('agenda_nlu.owner_fit.w.evaluate', side_effect=evaluate), patch('agenda_nlu.owner_fit.w.write_artifact', side_effect=write):
                first = run(base,source)
                second = run(base,source)
            self.assertEqual(calls, [(['a'],['b'])])
            self.assertEqual((first['status'],second['status']), ('trained','existing'))
            self.assertEqual(first['digest'],second['digest'])
            self.assertFalse(first['report']['test_evaluated'])
            self.assertFalse(first['report']['holdout_evaluated'])
            (Path(first['directory'])/'tensors.npz').write_bytes(b'changed')
            with self.assertRaises(ValueError): run(base,source)


if __name__ == '__main__': unittest.main()
