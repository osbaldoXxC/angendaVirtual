import json
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.role_baselines import compare, metrics
from agenda_nlu.weak_classic import _load_development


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


class WeakClassicPartitionsTest(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.directory = Path(folder.name)
        self.rows = [
            dict(id=split, text=f"texto ficticio {split}", group=f"group-{split}", split=split,
                 source="weak-es-1", reviewed_by_human=False)
            for split in ("train", "validation", "test", "holdout")
        ]
        self.index = {row["id"]: dict(group=row["group"], split=row["split"],
                                     text_sha256=sha256(row["text"].encode()).hexdigest())
                      for row in self.rows}

    def _write_inputs(self, rows):
        training = ("\n".join(map(json.dumps, rows)) + "\n").encode()
        assignments = json.dumps(self.index).encode()
        (self.directory / "training.jsonl").write_bytes(training)
        (self.directory / "partitions.json").write_bytes(assignments)
        coverage = dict(source="weak-es-1", reviewed_by_human=False,
                        training_sha256=sha256(training).hexdigest(),
                        assignment_sha256=sha256(assignments).hexdigest())
        (self.directory / "coverage.json").write_text(json.dumps(coverage), encoding="utf8")
        return coverage

    def test_only_train_and_validation_with_both_fingerprints(self):
        coverage = self._write_inputs(self.rows)
        train, validation, summary = _load_development(self.directory)
        self.assertEqual(train, [self.rows[0]])
        self.assertEqual(validation, [self.rows[1]])
        self.assertEqual(summary, coverage)
        (self.directory / "partitions.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "Unexpected weak training data or partitions"):
            _load_development(self.directory)

    def test_rejects_active_row_mismatch_even_with_current_hash(self):
        changes = ({"split": "test"}, {"text": "texto modificado"},
                   {"group": "wrong-group"}, {"reviewed_by_human": True})
        for change in changes:
            with self.subTest(change=change):
                self._write_inputs([dict(self.rows[0], **change), *self.rows[1:]])
                with self.assertRaisesRegex(ValueError, "frozen assignment or provenance"):
                    _load_development(self.directory)

    def test_detects_leakage_across_all_partitions_from_metadata(self):
        for key in ("group", "text_sha256"):
            with self.subTest(key=key):
                original = self.index["holdout"][key]
                self.index["holdout"][key] = self.index["test"][key]
                self._write_inputs(self.rows[:2])
                with self.assertRaisesRegex(ValueError, "overlapping partitions"):
                    _load_development(self.directory)
                self.index["holdout"][key] = original
