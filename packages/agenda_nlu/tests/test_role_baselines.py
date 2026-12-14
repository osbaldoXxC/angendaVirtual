from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.role_baselines import compare, metrics


class RoleBaselinesTest(TestCase):
    def test_counts_and_only_supported_intents(self):
        result=metrics(['CREATE_EVENT','OUT_OF_SCOPE','QUERY_EVENTS'],
                       ['OUT_OF_SCOPE','CREATE_EVENT','QUERY_EVENTS'])
        self.assertEqual(result['false_rejection'],dict(count=1,support=2,rate=0.5))
        self.assertEqual(result['false_acceptance_oos'],dict(count=1,support=1,rate=1))
        self.assertEqual(result['by_intent']['QUERY_EVENTS']['support'],1)
        self.assertNotIn('CANCEL_EVENT',result['by_intent'])

    @patch('agenda_nlu.role_baselines.load_predictor')
    @patch('agenda_nlu.role_baselines.IntentBaseline')
    @patch('agenda_nlu.role_baselines.development')
    def test_uses_train_only_and_same_validation(self, development, baseline, loader):
        development.return_value=[SimpleNamespace(split='train',text='train one',intent='CREATE_EVENT'),
            SimpleNamespace(split='train',text='train two',intent='OUT_OF_SCOPE'),
            SimpleNamespace(split='validation',text='fictional hidden phrase',intent='CREATE_EVENT')]
        baseline.return_value.predict.return_value=('CREATE_EVENT',)
        loader.return_value=(Path('.'),lambda directory,text:dict(status='experimental_candidate',intent='CREATE_EVENT'))
        evidence=dict(train_count=2,validation_count=1,input_sha256='a'*64,validation_sha256='b'*64,
                      directory='subword-123',artifacts={'intent.int8.onnx':'c'*64})
        result=compare(Path('.'),evidence)
        self.assertEqual(baseline.call_count,2)
        self.assertEqual([call.args[0].random_seed for call in baseline.call_args_list],[505,505])
        self.assertEqual([x.text for x in baseline.return_value.fit_train.call_args.args[0]],['train one','train two'])
        self.assertEqual(baseline.return_value.predict.call_args.args[0],['fictional hidden phrase'])
        self.assertEqual(result['comparisons']['pytorch_export_int8']['correct'],1)
        self.assertNotIn('fictional hidden phrase',str(result))
        loader.assert_called_once_with(Path('.'),evidence,int8=True)
