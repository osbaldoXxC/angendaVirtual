from pathlib import Path
from unittest import TestCase

from agenda_nlu.creation_candidate import creation_candidate
from agenda_nlu.dictated_creation import DICTATED, HOURS, dictated_questions

MODEL=Path('fixture')
INFER=lambda *_: {'status':'experimental_candidate','intent':'CREATE_EVENT'}


class CreationDurationTest(TestCase):
    def test_duration_literal_spans_for_spoken_and_quoted_creation(self):
        for duration in ('media hora','un cuarto de hora','una hora','1 hora','dos horas',
                         'una hora y media','una hora y cuarto','una hora y 45 minutos','una hora y 60 minutos',
                         'un minuto','1 minuto','45 minutos','cuarenta y cinco minutos'):
            variants=(f'Agenda visita mañana a las 14:30 durante {duration} para revisar las cuentas en oficina modalidad virtual',
                      f'Agenda «📅 Visita» mañana a las 14:30 durante {duration}, motivo: informe, lugar: oficina, modalidad: virtual')
            for text in variants:
                with self.subTest(text=text):
                    result=creation_candidate(text,MODEL,infer=INFER)
                    self.assertEqual(result.status,'candidate')
                    entities=result.candidate['entities']
                    spans={e['label']:e for e in entities}
                    self.assertEqual(spans['DURATION']['value'],duration)
                    self.assertEqual(text[spans['DURATION']['start']:spans['DURATION']['end']],duration)
                    self.assertLess(spans['TIME']['end'],spans['DURATION']['start'])
                    self.assertNotIn('END_TIME',spans)
                    self.assertEqual(set(result.candidate),{'intent','entities'})
                    self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in entities))

    def test_ambiguous_invalid_and_conflicting_durations_never_form_candidate(self):
        tail=' para revisar las cuentas en oficina modalidad virtual'
        for hours in ('a las 14:30 durante 0 minutos','a las 14:30 durante 01 hora',
                      'a las 14:30 durante una hora y 0 minutos',
                      'a las 14:30 durante 45 minutos durante 30 minutos',
                      'a las 14:30 hasta las 15:30 durante 45 minutos',
                      'de 14:30 durante una hora','a las 14:30 durante 15:30',
                      'a las 14:30 durante una hora o dos horas',
                      'a las 14:30 durante no una hora'):
            text='Agenda visita mañana '+hours+tail
            with self.subTest(text=text):
                self.assertNotEqual(creation_candidate(text,MODEL,infer=INFER).status,'candidate')
        for text in ('Agenda visita mañana sin hora durante una hora'+tail,
                     'Agenda visita el 2028-05-20 todo el día durante una hora'+tail):
            self.assertNotEqual(creation_candidate(text,MODEL,infer=INFER).status,'candidate')

    def test_partial_duration_asks_missing_fields_and_group_positions_are_stable(self):
        self.assertEqual(DICTATED.groups,9)
        self.assertEqual(__import__('re').compile(HOURS).groups,3)
        partial='Agenda visita mañana a las 14:30 durante una hora y media'
        questions=dictated_questions(partial)
        self.assertTrue(any('motivo' in question for question in questions))
        self.assertTrue(any('lugar' in question for question in questions))
        self.assertIn('¿La cita es presencial, virtual o telefónica?',questions)
        self.assertNotEqual(creation_candidate(partial,MODEL,infer=INFER).status,'candidate')
