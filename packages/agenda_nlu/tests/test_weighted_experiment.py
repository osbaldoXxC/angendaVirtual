import unittest
import tempfile
import json
import hashlib
from pathlib import Path
from unittest.mock import patch
import torch
from types import SimpleNamespace
from agenda_nlu.weighted_experiment import intent_weights, weighted_order


class WeightedExperimentTest(unittest.TestCase):
    def test_loss_weights_align_with_vocab_without_reading_validation(self):
        common=(SimpleNamespace(split='train',intent='A'),)
        rare=(SimpleNamespace(split='train',intent='B'),)
        self.assertEqual(intent_weights([common]*100+[rare],('B','A','C')).tolist(),[5.,1.,1.])
        with self.assertRaises(ValueError):
            intent_weights([common,(SimpleNamespace(split='validation',intent='A'),)],('A',))
        with self.assertRaises(ValueError):
            intent_weights([rare],('A',))

    def test_train_only_bounded_reproducible(self):
        train=[(SimpleNamespace(split='train', intent='common'),)]*100 + [(SimpleNamespace(split='train', intent='rare'),)]
        first=weighted_order(train,101)
        self.assertEqual(first,weighted_order(train,101))
        self.assertEqual(len(first),len(train))
        self.assertTrue(all(0 <= i < len(train) for i in first))
        self.assertGreater(sum(i==100 for i in first), 1)
        with self.assertRaises(ValueError): weighted_order([(SimpleNamespace(split='validation',intent='common'),)],101)

    def test_reuse_and_selected_baseline_when_short_loses(self):
        from agenda_nlu.weighted_experiment import run
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); source=root/'development.jsonl'; source.write_bytes(b'development fixture')
            sha=lambda b: hashlib.sha256(b).hexdigest()
            fingerprint=sha(source.read_bytes()); name='curated-'+'a'*16; base=root/name; base.mkdir()
            for filename, content in (('metadata.json',b'meta'),('tensors.npz',b'tensors'),('entities.crfsuite',b'crf')):
                (base/filename).write_bytes(content)
            (base/'report.json').write_text(json.dumps({'input_sha256':fingerprint,'selected_configuration':'bigru_drop01','selected_seed':101}),encoding='utf-8')
            (base/'hybrid.json').write_text(json.dumps({'crf_sha256':sha(b'crf'),'input_sha256':fingerprint,'baseline_sha256':sha(b'tensors')}),encoding='utf-8')
            (base/'artifacts.json').write_text(json.dumps({key:sha((base/key).read_bytes()) for key in ('metadata.json','tensors.npz','report.json')}),encoding='utf-8')
            cycle={'model':name,'development':{'file':source.name,'sha256':fingerprint},'short_experiment':{'selected':False,'baseline':name,'candidate':'curated-'+'b'*16}}
            token=SimpleNamespace(vocabulary=('a','b')); names=('A','B'); tags={'O':0}
            rows=[SimpleNamespace(split='train',intent='A'),SimpleNamespace(split='validation',intent='B')]
            encoded=[(row,) for row in rows]
            def write(path,*args):
                (path/'metadata.json').write_bytes(b'new-meta'); (path/'tensors.npz').write_bytes(b'new-tensors')
            patches=(patch('agenda_nlu.weighted_experiment.read_train_validation',return_value=rows),
                     patch('agenda_nlu.weighted_experiment.check_isolation'),
                     patch('agenda_nlu.weighted_experiment.w.prepare',return_value=(token,('a',),names,tags,encoded)),
                     patch('agenda_nlu.weighted_experiment.w.load_artifact',return_value=(object(),token,('a',),names,tags,1)),
                     patch('agenda_nlu.weighted_experiment.compare',return_value={'neural':{},'neural_intent_crf_entities':{}}),
                     patch('agenda_nlu.weighted_experiment.fit_weighted',return_value=(object(),3,0.5)),
                     patch('agenda_nlu.weighted_experiment.w.evaluate',return_value=({},torch.zeros((1,2)),torch.zeros(1,dtype=torch.long),None)),
                     patch('agenda_nlu.weighted_experiment.w.write_artifact',side_effect=write))
            from contextlib import ExitStack
            with ExitStack() as stack:
                mocks=[stack.enter_context(p) for p in patches]
                first=run(root,cycle=cycle); second=run(root,cycle=cycle)
                self.assertEqual(first,second); self.assertEqual(mocks[5].call_count,1)
                winning={'model':name, 'development':{'file':'unused','sha256':'unused'},
                         'short_experiment':{'selected':True,'candidate':name,'data':{'file':source.name,'sha256':fingerprint}}}
                self.assertEqual(run(root,cycle=winning),first)
                self.assertEqual(mocks[5].call_count,1)
                self.assertFalse(first['test_evaluated']); self.assertFalse(first['holdout_evaluated'])
                target=next(root.glob('weighted-*')); (target/'tensors.npz').write_bytes(b'altered')
                with self.assertRaises(ValueError): run(root,cycle=cycle)



if __name__=='__main__': unittest.main()
