from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
import unittest

from agenda_nlu.creation_candidate import creation_candidate
from agenda_nlu.relative_dates import FUTURE_RELATIVE_PATTERN, QUERY_RELATIVE_PATTERN, relative_offset
from agenda_nlu.spanish_dates import normalize_spanish_date
from agenda_nlu.text_turn import _interpret
import re


class SharedRelativeDatesTest(unittest.TestCase):
    def test_shared_grammar_quantities_and_resolution_use_local_day(self):
        now=datetime(2027,1,1,2,tzinfo=timezone.utc)
        for text,offset in (('hoy',0),('ayer',-1),('anteayer',-2),('manana',1),
                            ('pasado manana',2),('dentro de un dia',1),('en una semana',7),
                            ('en 1 semana',7),('dentro de dos días',2),('en 9999 semanas',69993),
                            ('hace doce semanas',-84),('hace 2 dias',-2)):
            with self.subTest(text=text):
                self.assertEqual(relative_offset(text),offset)
                self.assertIsNotNone(re.fullmatch(QUERY_RELATIVE_PATTERN,text,re.I))
        self.assertEqual(normalize_spanish_date('en dos días',now,'America/Guatemala').start,date(2027,1,2))
        self.assertEqual(normalize_spanish_date('hace una semana',now,'America/Guatemala').start,date(2026,12,24))
        for text in ('en 0 días','en 01 día','en 1 días','en 2 día','en un semana',
                     'en una día','en 10000 días','en trece días','hace 02 semanas'):
            self.assertIsNone(relative_offset(text),text)
            self.assertEqual(normalize_spanish_date(text,now,'UTC').status,'clarification_required')
        for past in ('ayer','anteayer','hace un día'):
            self.assertIsNone(re.fullmatch(FUTURE_RELATIVE_PATTERN,past,re.I))

    def test_queries_keep_literal_and_availability_excludes_past(self):
        infer=lambda *_: {'status':'experimental_candidate','intent':'QUERY_EVENTS'}
        availability=lambda *_: {'status':'experimental_candidate','intent':'CHECK_AVAILABILITY'}
        preview=lambda *_args,**_kwargs: SimpleNamespace(status='clarification_required',questions=[])
        for day in ('anteayer','hace una semana','en dos dias','dentro de 3 semanas','pasado manana'):
            result=_interpret('Consulta mis citas '+day,Path('.'),infer,preview)
            self.assertEqual(result['candidate']['dateText'],day)
        for day in ('hoy','en dos días','dentro de una semana'):
            result=_interpret('Consulta disponibilidad '+day,Path('.'),availability,preview)
            self.assertEqual(result['candidate']['dateText'],day)
        for day in ('ayer','anteayer','hace dos días','en 01 día','en 2 día'):
            self.assertNotEqual(_interpret('Consulta disponibilidad '+day,Path('.'),availability,preview)['status'],'candidate')

    def test_creation_preserves_full_literal_and_rejects_second_dates(self):
        infer=lambda *_: {'status':'experimental_candidate','intent':'CREATE_EVENT'}
        for day in ('en dos días','dentro de una semana','pasado manana'):
            for template in ('Agenda «Revisión» {} a las 10:00, motivo: informe, lugar: oficina, modalidad: virtual',
                             'Agenda revisión {} a las 10:00 para revisar cuentas en oficina modalidad virtual'):
                text=template.format(day)
                result=creation_candidate(text,Path('.'),infer=infer)
                self.assertEqual(result.status,'candidate',text)
                entity=next(e for e in result.candidate['entities'] if e['label']=='DATE')
                self.assertEqual(entity['value'],day)
                self.assertEqual(text[entity['start']:entity['end']],day)
        for day in ('hace un día','ayer','en 01 día','en 2 día','mañana en dos días'):
            text='Agenda revisión '+day+' a las 10:00 para revisar cuentas en oficina modalidad virtual'
            self.assertIsNone(creation_candidate(text,Path('.'),infer=infer).candidate,text)
        text='Agenda revisión mañana a las 10:00 para revisar cuentas en dos días modalidad virtual'
        self.assertIsNone(creation_candidate(text,Path('.'),infer=infer).candidate)
