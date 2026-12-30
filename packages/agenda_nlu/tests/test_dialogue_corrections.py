from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu.curation import checked, encode
from agenda_nlu.dialogue_corrections import METHOD, additions, recover
from agenda_nlu.pilot import digest


def fixture(key, family, text, *, group=None, split='train'):
    group=group or 'grupo-'+key
    fingerprint=sha256(text.encode('utf-8')).hexdigest()
    intent='REJECT_ACTION' if family.endswith(':02') else 'PROVIDE_INFORMATION'
    provenance=dict(id=key,source='synthetic_template_v2',template_family=family,
                    split_group=family,scenario_group='dialogo_confirmacion',text_sha256=fingerprint)
    row=dict(id=key,text=text,scenario_group='dialogo_confirmacion')
    assignment=dict(group=group,split=split,text_sha256=fingerprint)
    vote=dict(id=key,group=group,split=split,reviewed_by_human=False,provenance=provenance,
              votes={'template':intent,'rules':['CANCEL_EVENT'] if intent=='REJECT_ACTION' else []},
              issues=['conflicting_votes'] if intent=='REJECT_ACTION' else ['template_only'],
              flags=[] if intent=='REJECT_ACTION' else ['ambiguous'],entities=[])
    return row,assignment,vote


class DialogueCorrectionsTest(TestCase):
    def setUp(self):
        self.examples=(
            fixture('r','dialogo_confirmacion:02','No, cancela la propuesta que acabas de preparar para revisión de música.'),
            fixture('l','dialogo_confirmacion:03','El lugar que faltaba es la habitación, dirección calle del Cedro 44.'),
            fixture('m','dialogo_confirmacion:07','El motivo que faltaba es revisar láminas.'),
        )

    def test_recover_literal_unicode_spans_without_authority(self):
        for triple,intent,labels in zip(self.examples,
                ('REJECT_ACTION','PROVIDE_INFORMATION','PROVIDE_INFORMATION'),
                (('EVENT_REFERENCE',),('LOCATION','ADDRESS'),('REASON',)),strict=True):
            before=deepcopy(triple)
            row=recover(*triple)
            self.assertEqual(triple,before)
            self.assertEqual(checked(row),row)
            self.assertEqual(row['intent'],intent)
            self.assertEqual(row['annotation_method'],METHOD)
            self.assertEqual(row['text_sha256'],sha256(row['text'].encode()).hexdigest())
            self.assertEqual(row['provenance'],triple[2]['provenance'])
            self.assertEqual(row['group'],triple[1]['group'])
            self.assertEqual(row['split'],'train')
            self.assertFalse(row['reviewed_by_human'])
            self.assertTrue(row['requires_context'])
            self.assertEqual(tuple(e['label'] for e in row['entities']),labels)
            for e in row['entities']:
                self.assertEqual(row['text'][e['start']:e['end']],e['value'])
            self.assertFalse({'proposalId','owner','permission','approved'} & row.keys())

    def test_recover_rejects_provenance_votes_conflicts_and_nontrain(self):
        for mutation in ('assignment_split','vote_split','group','id','source','family','scenario',
                         'assignment_sha','provenance_sha','human','intent','rules','issues','flags','span'):
            row,assignment,vote=deepcopy(self.examples[2])
            if mutation=='assignment_split': assignment['split']='validation'
            if mutation=='vote_split': vote['split']='test'
            if mutation=='group': vote['group']='otro'
            if mutation=='id': vote['id']='otro'
            if mutation=='source': vote['provenance']['source']='other'
            if mutation=='family': vote['provenance']['split_group']='otro'
            if mutation=='scenario': row['scenario_group']='otro'
            if mutation=='assignment_sha': assignment['text_sha256']='0'*64
            if mutation=='provenance_sha': vote['provenance']['text_sha256']='0'*64
            if mutation=='human': vote['reviewed_by_human']=True
            if mutation=='intent': vote['votes']['template']='CANCEL_EVENT'
            if mutation=='rules': vote['votes']['rules']=['CREATE_EVENT']
            if mutation=='issues': vote['issues']=[]
            if mutation=='flags': vote['flags']=[]
            if mutation=='span': vote['entities']=[dict(action=0,label='REASON',value='láminas',start=row['text'].index('láminas'),end=row['text'].index('láminas')+7)]
            self.assertIsNone(recover(row,assignment,vote),mutation)
        for text in ('El motivo que faltaba es revisar láminas y comprar pan.',
                     'El motivo que faltaba es quizá revisar láminas.',
                     'El motivo que faltaba es las láminas.',
                     'El motivo que faltaba es revisar láminas. Cancela la cita.'):
            self.assertIsNone(recover(*fixture('bad','dialogo_confirmacion:07',text)),text)

    def test_additions_train_gate_blocklist_duplicates_and_reserved_groups(self):
        one=fixture('one','dialogo_confirmacion:07','El motivo que faltaba es revisar planos.')
        duplicate=fixture('dup','dialogo_confirmacion:07','El motivo que faltaba es revisar planos.')
        blocked=fixture('blocked','dialogo_confirmacion:07','El motivo que faltaba es ordenar papeles.')
        reserved=fixture('reserved','dialogo_confirmacion:07','El motivo que faltaba es revisar cubiertas.',group='reserved')
        test=fixture('test','dialogo_confirmacion:07','El motivo que faltaba es revisar fichas.',group='reserved',split='test')
        triples=[one,duplicate,blocked,reserved,test]
        rows={r['id']:r for r,_,_ in triples}
        index={r['id']:a for r,a,_ in triples}
        class TrainOnly(dict):
            def __getitem__(self,key):
                if key=='test': raise AssertionError('nontrain votes must not be read')
                return super().__getitem__(key)
        weak=TrainOnly({r['id']:v for r,_,v in triples})
        output,skipped=additions(rows,index,weak,[],{'blocked'})
        self.assertEqual([r['id'] for r in output],['one'])
        self.assertEqual(skipped,{'dialogo_confirmacion:07':2})
        output,_=additions(rows,index,weak,[recover(*one)],set())
        self.assertNotIn('dup',[r['id'] for r in output])

    def test_synthetic_transfer_report_checks_integrity_without_corpus(self):
        from agenda_nlu import dialogue_probe
        old={'input_sha256':'a'*64,'validation_sha256':'v'*64,'training':{'configuration':{'seed':1}}}
        model={'input_sha256':'b'*64,'validation_sha256':'v'*64,'training':{'configuration':{'seed':1}},
               'activated':False,'holdout_evaluated':False,'test_evaluated':False}
        extra=[dict(id='new',text='El motivo que faltaba es revisar planos.',split='train',
                    requires_context=True,reviewed_by_human=False,annotation_method=METHOD)]
        report={'baseline_sha256':old['input_sha256'],'annotation_method':METHOD,'development':model,
                'added':1,'added_sha256':digest(encode(extra))}
        prior=[SimpleNamespace(text='texto ficticio de entrenamiento')]
        updated=prior+[SimpleNamespace(text=extra[0]['text'])]
        controls={'PROVIDE_INFORMATION':['Respuesta sintética nueva'],
                  'REJECT_ACTION':['Rechazo sintético nuevo'],
                  'CANCEL_EVENT':['Cancelación sintética nueva']}
        predict=lambda directory,text: {'intent':'PROVIDE_INFORMATION' if text.startswith('Respuesta') else
                                        'REJECT_ACTION' if text.startswith('Rechazo') else 'CANCEL_EVENT'}
        with patch.object(dialogue_probe,'refusal_evidence',return_value=old), \
             patch.object(dialogue_probe,'read',return_value=report), \
             patch.object(dialogue_probe,'development',side_effect=lambda root,item: prior if item is old else updated), \
             patch.object(dialogue_probe,'read_lines',return_value=[{'text':'base'}]+extra), \
             patch.object(dialogue_probe,'load_package',return_value=({},{})), \
             patch.object(dialogue_probe,'load_predictor',return_value=(Path('.'),predict)), \
             patch.object(dialogue_probe,'CONTROLS',controls):
            result=dialogue_probe.diagnostics(Path('.'))
            self.assertEqual(result['input_sha256'],model['input_sha256'])
            self.assertEqual(result['baseline_sha256'],old['input_sha256'])
            self.assertEqual(result['comparisons']['after']['correct'],3)
            self.assertFalse(result['activated'])
            probes=[(name,text) for name,items in controls.items() for text in items]
            self.assertEqual(result['probes_sha256'],digest(json.dumps(probes,ensure_ascii=False).encode()))
            for field in ('baseline_sha256','annotation_method','added_sha256','added'):
                saved=report[field]
                report[field]='incorrect'
                with self.assertRaises(ValueError,msg=field): dialogue_probe.diagnostics(Path('.'))
                report[field]=saved
            model['test_evaluated']=True
            with self.assertRaises(ValueError): dialogue_probe.diagnostics(Path('.'))

    def test_literal_evidence_integrity_without_training_or_private_inputs(self):
        from contextlib import ExitStack
        from agenda_nlu import dialogue_experiment
        extra=[recover(*self.examples[0]),recover(*self.examples[2])]
        source=[dict(id='old-train',text='texto train ficticio',split='train'),
                dict(id='old-valid',text='texto validation ficticio',split='validation')]
        validation_sha=digest(encode([source[1]]))
        base=dict(input_sha256='a'*64,validation_sha256=validation_sha,train_count=7,
                  training={'configuration':{'seed':505}})
        fingerprint=digest(encode(source+extra))
        model=dict(train_count=9,validation_sha256=validation_sha)
        prior=[SimpleNamespace(text='primero'),SimpleNamespace(text='segundo')]
        updated=prior+[SimpleNamespace(text='tercero'),SimpleNamespace(text='cuarto')]
        with ExitStack() as stack:
            def mock(name, **kwargs): return stack.enter_context(patch.object(dialogue_experiment,name,**kwargs))
            mock('refusal_evidence',return_value=base)
            mock('development',return_value=prior)
            mock('decisions',return_value=({},set(),None))
            mock('owner_key',return_value=b'ficticia')
            mock('read_state',return_value=({}, {}, {}))
            mock('read_lines',return_value=source)
            mock('additions',return_value=(extra,{}))
            mock('save_version',return_value={'file':'development-synthetic.jsonl','sha256':fingerprint})
            mock('load_records',return_value=(updated,fingerprint))
            mock('check_isolation')
            mock('store_entities')
            mock('read',return_value={})
            trainer=mock('run',return_value=model)
            mock('load_predictor',return_value=(Path('.'),lambda *_:None))
            report=dialogue_experiment.experiment(Path('.'))
            self.assertEqual(report['baseline_sha256'],base['input_sha256'])
            self.assertEqual(report['annotation_method'],METHOD)
            self.assertEqual(report['added'],2)
            self.assertEqual(report['added_sha256'],digest(encode(extra)))
            self.assertEqual(report['development']['validation_sha256'],validation_sha)
            self.assertEqual(report['families'],{'dialogo_confirmacion:02':1,'dialogo_confirmacion:07':1})
            self.assertEqual(trainer.call_count,1)  # Mock only; no training was invoked.
            base['validation_sha256']='0'*64
            with self.assertRaises(ValueError): dialogue_experiment.experiment(Path('.'))
