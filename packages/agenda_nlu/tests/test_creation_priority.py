from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock, patch

from agenda_nlu.creation_candidate import CreationResult
from agenda_nlu.creation_priority import prioritized_creation
from agenda_nlu.scope_policy import REFUSAL

MODEL=Path('fixture')
INFER=lambda *_: {'status':'experimental_candidate','intent':'CREATE_EVENT'}
CIVIL='Agenda «📅 Revisión» mañana sin hora para revisar cuentas en oficina modalidad virtual'
TIMED='Agenda «📅 Revisión» mañana a las 14:30, motivo: informe, lugar: oficina, modalidad: virtual'


class CreationPriorityTest(TestCase):
    def test_real_civil_and_timed_preserve_literal_priority_offsets(self):
        for base in (CIVIL,TIMED):
            for priority in ('baja','normal','ALTA','urgente'):
                text=base+' con prioridad '+priority+'.'
                with self.subTest(text=text):
                    result=prioritized_creation(text,MODEL,infer=INFER)
                    self.assertEqual(result.status,'candidate')
                    self.assertEqual(set(result.candidate),{'intent','entities'})
                    entities=result.candidate['entities']
                    entry=entities[-1]
                    self.assertEqual(entry['label'],'PRIORITY')
                    self.assertEqual(entry['value'],priority)
                    self.assertEqual(text[entry['start']:entry['end']],priority)
                    self.assertEqual(entry['start'],text.index(priority))
                    self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in entities))
                    self.assertEqual(sum(e['label']=='PRIORITY' for e in entities),1)

    def test_scope_limits_and_conflicting_or_invalid_priority(self):
        for suffix in (' con prioridad alta con prioridad baja',' prioridad alta',' con prioridad extrema',
                       ' con prioridad alta y prioridad baja',' con prioridad alta y cancela otra cita'):
            result=prioritized_creation(CIVIL+suffix,MODEL,infer=INFER)
            self.assertNotEqual(result.status,'candidate',suffix)
        refusal=prioritized_creation(CIVIL+' con prioridad alta y compra pan',MODEL,infer=INFER)
        self.assertEqual(refusal,CreationResult('unsupported',questions=(REFUSAL,)))
        self.assertNotEqual(prioritized_creation(CIVIL+' con prioridad alta'+' '*513,MODEL,infer=INFER).status,'candidate')
        self.assertNotEqual(prioritized_creation(CIVIL+'\ncon prioridad alta',MODEL,infer=INFER).status,'candidate')

    def test_quoted_priority_is_not_an_outside_filter(self):
        base=CIVIL.replace('📅 Revisión','prioridad alta')
        result=prioritized_creation(base,MODEL,infer=INFER)
        self.assertEqual(result.status,'candidate')
        self.assertFalse(any(e['label']=='PRIORITY' for e in result.candidate['entities']))
        result=prioritized_creation(base+' con prioridad baja',MODEL,infer=INFER)
        self.assertEqual(result.status,'candidate')
        self.assertEqual(result.candidate['entities'][-1]['value'],'baja')

    @patch('agenda_nlu.creation_priority.creation_candidate')
    @patch('agenda_nlu.creation_priority.civil_candidate')
    def test_dispatch_forwards_dependencies_and_does_not_add_to_non_candidate(self,civil,timed):
        civil.return_value=None
        timed.return_value=CreationResult('clarification_required',questions=('Falta información.',))
        verify=Mock(); dialogue=Mock()
        text='Crea cita con prioridad alta.'
        result=prioritized_creation(text,MODEL,infer=INFER,dialogue=dialogue,verify_dates=verify)
        self.assertEqual(result,timed.return_value)
        civil.assert_called_once_with('Crea cita',MODEL,infer=INFER,verify_dates=verify)
        timed.assert_called_once_with('Crea cita',MODEL,infer=INFER,dialogue=dialogue)
        civil.reset_mock(); timed.reset_mock()
        civil.return_value=CreationResult('unavailable')
        self.assertEqual(prioritized_creation(text,MODEL,infer=INFER,verify_dates=verify).status,'unavailable')
        timed.assert_not_called()

    @patch('agenda_nlu.creation_priority.civil_candidate')
    def test_conflicting_existing_priority_is_never_returned(self,civil):
        civil.return_value=CreationResult('candidate',candidate={'intent':'CREATE_EVENT','entities':[
            {'label':'PRIORITY','start':0,'end':6,'value':'Agenda'}]})
        self.assertEqual(prioritized_creation(CIVIL+' con prioridad baja',MODEL,infer=INFER).status,
                         'clarification_required')
