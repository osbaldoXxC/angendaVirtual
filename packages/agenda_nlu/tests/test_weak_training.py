import json
import tempfile
import unittest
from pathlib import Path

import torch

from agenda_nlu import weak_training as w
from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.models import ModelOutput
from agenda_nlu.tokenizers import TokenSpan
from agenda_nlu.training_comparison import _score
from agenda_nlu.training_components import BatchConfig

class WeakTrainingTest(unittest.TestCase):
    def rows(self):
        return [{'id':str(i),'text':text,'split':split,'group':'g'+str(i),'intent':intent,
                 'entities':[{'start':len(prefix),'end':len(text),'label':'ASSIGNEE','value':text[len(prefix):]}],
                 'source':'synthetic'}
                for i,(prefix,text,split,intent) in enumerate((('crea con ','crea con ana','train','CREATE_EVENT'),
                    ('consulta con ','consulta con luis','train','QUERY_EVENTS'),('crea con ','crea con rosa','validation','CREATE_EVENT'),
                    ('consulta con ','consulta con eva','test','QUERY_EVENTS')))]

    def test_validation_alignment_and_artifact(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory); source=path/'training.jsonl'
            source.write_text(''.join(json.dumps(x)+'\n' for x in self.rows()),encoding='utf-8')
            rows,digest=w.load_records(source); tokenizer,chars,names,tags,data=w.prepare(rows)
            self.assertEqual(len(digest),64)
            self.assertEqual(len(data),4)
            model=w.WeakModel(len(tokenizer.vocabulary),len(chars),len(names),len(tags),'bigru')
            w.write_artifact(path,model,tokenizer,chars,names,tags,'bigru',1.0)
            result=w.infer_text(path,'crea con juan')
            self.assertEqual(result['status'],'experimental_candidate')
            self.assertIn('entities',result)
            (path/'tensors.npz').write_bytes(b'bad')
            with self.assertRaises((ValueError,OSError)):
                w.load_artifact(path)

    def test_cross_partition_group_rejected(self):
        records=self.rows(); records[-1]['group']=records[0]['group']
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'training.jsonl'
            path.write_text(''.join(json.dumps(x)+'\n' for x in records),encoding='utf-8')
            with self.assertRaises(ValueError): w.load_records(path)

    def test_evaluation_class_absent_in_train_kept_in_catalog(self):
        records=self.rows(); records[-1]['intent']='REJECT_ACTION'
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'training.jsonl'
            path.write_text(''.join(json.dumps(x)+'\n' for x in records),encoding='utf-8')
            rows,_=w.load_records(path)
            _,_,names,tags,_=w.prepare(rows)
            self.assertIn('REJECT_ACTION',names)
            self.assertEqual(len(names),28)
            self.assertEqual((len(tags)-1)//2,38)

    def test_comparison_counts_invalid_bio_as_missed_gold(self):
        tags = {"O": 0, "B-ASSIGNEE": 1, "I-ASSIGNEE": 2}
        validation = [
            (w.Record(str(i), name, "validation", str(i), "ASSIGN_EVENT",
                      (EntitySpan(0, len(name), "ASSIGNEE"),), "synthetic"),
             (TokenSpan(name, 0, len(name), 1),), (1,), 0, (1,))
            for i, name in enumerate(("ana", "eva"))
        ]

        def predict(_tokens, mask):
            return ModelOutput(
                torch.tensor([[1.0, 0.0], [0.0, 1.0]]),
                torch.tensor([[[0.0, 1.0, 0.0]], [[0.0, 0.0, 1.0]]]),
                mask,
            )

        result = _score(predict, validation, BatchConfig(2, 0, 2, 3, 1, 2), tags)
        self.assertEqual(result["intent_accuracy"], 0.5)
        self.assertEqual(result["exact_entity_micro_f1"], 2 / 3)
        self.assertEqual(result["invalid_bio_sequences"], 1)
