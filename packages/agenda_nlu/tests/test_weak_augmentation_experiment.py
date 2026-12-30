import json
import tempfile
import unittest
from pathlib import Path
from agenda_nlu import weak_augmentation_experiment as a
from agenda_nlu import weak_training as w

class WeakAugmentationTest(unittest.TestCase):
    def record(self, identifier, split, group, text):
        return {'id':identifier,'split':split,'group':group,'text':text,'intent':'CREATE_EVENT','entities':[],'source':'synthetic'}

    def test_test_rows_skipped_and_groups_checked(self):
        rows=[self.record('a','train','one','crea cita'),self.record('b','validation','two','agenda cita'),
              {'split':'test'}, {'split':'holdout'}]
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'data.jsonl'; path.write_text(''.join(json.dumps(r)+'\n' for r in rows),encoding='utf-8')
            result=a.read_train_validation(path)
            self.assertEqual([r.split for r in result],['train','validation'])
            a.check_isolation(result)
            bad=a.read_train_validation(path); bad[1]=w.Record('b','agenda cita','validation','one','CREATE_EVENT',(),'synthetic')
            with self.assertRaises(ValueError): a.check_isolation(bad)

    def test_augmentation_rejects_test(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'aug.jsonl'; path.write_text(json.dumps(self.record('x','test','g','cita'))+'\n',encoding='utf-8')
            with self.assertRaises(ValueError): a.read_train_validation(path,augmentation=True)
