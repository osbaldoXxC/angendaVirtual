from copy import deepcopy
from hashlib import sha256
from unittest import TestCase

from agenda_nlu.quoted_roles import repair


def fixture(family, text, spans):
    digest=sha256(text.encode('utf-8')).hexdigest()
    row=dict(id='fake-1', text=text, group='g1', source='curated-es-v4/agreement',
             intent='CREATE_EVENT', split='train', reviewed_by_human=False,
             entities=[dict(label=label, start=text.index(value), end=text.index(value)+len(value), value=value)
                       for label,value in spans])
    vote=dict(id='fake-1', group='g1', split='train', text_sha256=digest, reviewed_by_human=False,
              votes={'template':'CREATE_EVENT'}, provenance=dict(id='fake-1',source='synthetic_template_v2',
              template_family=family,split_group=family,scenario_group=family.split(':')[0],text_sha256=digest))
    return row,vote


class QuotedRolesTest(TestCase):
    def setUp(self):
        self.civil=fixture('civil_sin_hora:08',
            'El 20 de agosto de 2028 aparta una actividad sin hora llamada «asesoría de inglés», sin ocupar el día completo.',
            [('DATE','20 de agosto de 2028'),('EVENT_TYPE','sin hora')])
        self.modal=fixture('modalidades_telefonica_personalizada:03',
            'Agéndame visita técnica el 26 de febrero de 2028 en modalidad «Taller externo» de mi catálogo, lugar el taller, para revisar la instalación.',
            [('EVENT_TITLE','visita técnica'),('DATE','26 de febrero de 2028'),('LOCATION','el taller'),('REASON','revisar la instalación')])

    def test_repairs_only_correct_role_with_exact_offsets_and_no_mutation(self):
        for pair,label,value in ((self.civil,'EVENT_TITLE','asesoría de inglés'),
                                 (self.modal,'MODALITY','Taller externo')):
            before=deepcopy(pair)
            result,reason=repair(*pair)
            self.assertEqual(reason,'repaired')
            self.assertEqual(pair,before)
            self.assertEqual(result['annotation_method'],'quoted-roles-es-v1')
            found=[e for e in result['entities'] if e['label']==label]
            self.assertEqual(len(found),1)
            self.assertEqual(found[0]['value'],value)
            self.assertEqual(result['text'][found[0]['start']:found[0]['end']],value)
            self.assertEqual(repair(result,pair[1])[1],'unchanged')
            self.assertEqual(len(result['entities']),len(pair[0]['entities'])+1)

    def test_missing_literal_place_and_purpose_are_repaired_together(self):
        row,vote=deepcopy(self.modal)
        row["entities"]=row["entities"][:2]
        result,reason=repair(row,vote)
        self.assertEqual(reason,"repaired")
        self.assertEqual([e["label"] for e in result["entities"]],
                         ["EVENT_TITLE","DATE","MODALITY","LOCATION","REASON"])
        self.assertEqual(result["provenance"],vote["provenance"])
        self.assertFalse(result["reviewed_by_human"])
        self.assertEqual(repair(result,vote),(result,"unchanged"))

    def test_provenance_and_existing_conflicts_are_rejected(self):
        for change in ('split','group','hash','split_group','source','reviewed','intent','existing'):
            row,vote=deepcopy(self.modal)
            if change=='split': vote['split']='validation'
            if change=='group': row['group']='g2'
            if change=='hash': vote['text_sha256']='0'*64
            if change=='split_group': vote['provenance']['split_group']='other'
            if change=='source': vote['provenance']['source']='other'
            if change=='reviewed': row['reviewed_by_human']=True
            if change=='intent': row['intent']='UPDATE_EVENT'
            if change=='existing': row['entities'][0]['label']='MODALITY'
            self.assertEqual(repair(row,vote),(None,'unclear_quoted_role'),change)
        row,vote=deepcopy(self.civil)
        vote['provenance']['template_family']='other:01'
        self.assertEqual(repair(row,vote),(row,'unchanged'))

    def test_invalid_date_grammar_and_missing_context(self):
        for old,new in [('20 de agosto de 2028','31 de febrero de 2028'),
                        ('«asesoría de inglés»','«asesoría» y «otra»'),
                        ('asesoría de inglés','asesoría o consulta')]:
            row,vote=deepcopy(self.civil)
            text=row['text'].replace(old,new)
            row,vote=fixture('civil_sin_hora:08',text,[('DATE', text[3:text.index(' aparta')]),('EVENT_TYPE','sin hora')])
            self.assertEqual(repair(row,vote),(None,'unclear_quoted_role'))
        row,vote=deepcopy(self.modal)
        row['entities']=[e for e in row['entities'] if e['label']!='DATE']
        self.assertEqual(repair(row,vote),(None,'unclear_quoted_role'))
