from pathlib import Path
from datetime import date
from unittest import TestCase
from unittest.mock import patch

from agenda_nlu import civil_candidate as civil_module
from agenda_nlu.civil_candidate import civil_candidate
from agenda_nlu.creation_candidate import CreationResult

MODEL=Path('fixture')
TEXT='Agenda «📅 Visita» mañana sin hora para revisar las cuentas en oficina modalidad virtual'


def infer(intent='CREATE_EVENT'):
    return lambda *_: {'status':'experimental_candidate','intent':intent}


class CivilCandidateTest(TestCase):
    def test_short_title_needs_literal_agreement_and_never_replaces_date_check(self):
        text=TEXT.replace("«📅 Visita»","Taller")
        actual=civil_candidate(text,MODEL,infer=infer())
        expected,dates=[],[]
        for e in actual.candidate["entities"]:
            item=dict(label=e["label"],start=e["start"],end=e["end"],text=e["value"])
            if item["label"]=="EVENT_TITLE":
                expected.append(item)
            if item["label"] in ("DATE","EVENT_TYPE"):
                dates.append(item)
        def prediction(entities):
            return dict(intent="CREATE_EVENT",status="experimental_candidate",entity_source="crf",entities=entities)
        def result(spans,temporal=dates):
            return civil_candidate(text,MODEL,infer=infer(),verify_dates=lambda part:
                civil_module.verify_short_civil(part,lambda _:prediction(temporal),lambda _:prediction(spans)))
        self.assertEqual(result(expected),actual)
        for spans in ([],None,[None],expected*2,[dict(expected[0],start=0)],
                      [dict(expected[0],text="Otro")],[dict(expected[0],label="MODALITY")]):
            self.assertEqual(result(spans).questions,("¿Puedes escribir el título exacto de la cita entre comillas?",))
        self.assertIsNone(result(expected,[]).candidate)
        for other in (TEXT,text.replace("Taller","Taller escolar")):
            self.assertEqual(civil_module.verify_short_civil(other,lambda _:"dates",lambda _:self.fail()),"dates")

    def test_specialist_can_veto_but_cannot_invent_civil_data(self):
        literal=civil_candidate(TEXT,MODEL,infer=infer())
        dates=[dict(label=e["label"],start=e["start"],end=e["end"],text=e["value"])
               for e in literal.candidate["entities"] if e["label"] in ("DATE","EVENT_TYPE")]
        def verify(found):
            return civil_candidate(TEXT,MODEL,infer=infer(),verify_dates=lambda _:dict(
                intent="CREATE_EVENT",status="experimental_candidate",entity_source="crf",entities=found))
        self.assertEqual(verify(dates+[dict(label="EVENT_TITLE",text="Otro título")]),literal)
        for wrong in (dates[:1],dates+[dates[0]],[dict(dates[0],start=1),dates[1]],
                      dates+[dict(label="TIME",text="12:00")],None):
            self.assertIsNone(verify(wrong).candidate)

    def test_unquoted_civil_title_keeps_literal_spans_and_requires_model_agreement(self):
        for text,title in (
            ('Agenda visita mañana sin hora para revisar las cuentas en oficina modalidad virtual','visita'),
            ('Agenda taller del 2028-02-28 al 2028-02-29 inclusive todo el día libre para revisar las cuentas en oficina modalidad virtual','taller'),
            ('Por favor programa una cita titulada revisión de archivo el 2028-05-20 sin hora para revisar planos en oficina modalidad telefónica','revisión de archivo'),
        ):
            with self.subTest(text=text):
                result=civil_candidate(text,MODEL,infer=infer())
                self.assertEqual(result.status,'candidate')
                entities=result.candidate['entities']
                entity=next(item for item in entities if item['label']=='EVENT_TITLE')
                self.assertEqual(entity['value'],title)
                self.assertEqual(text[entity['start']:entity['end']],title)
                self.assertTrue(all(text[item['start']:item['end']]==item['value'] for item in entities))
                self.assertFalse({'TIME','END_TIME'} & {item['label'] for item in entities})
                self.assertEqual(civil_candidate(text,MODEL,infer=infer('QUERY_EVENTS')).status,'clarification_required')

    def test_unquoted_civil_title_ambiguity_is_never_a_candidate(self):
        tail=' mañana sin hora para revisar las cuentas en oficina modalidad virtual'
        for title in ('una cita','una reunión','visita con Ana','visita cada lunes',
                      'visita y cancela la cita','visita mañana en dos días'):
            text='Agenda '+title+tail
            with self.subTest(title=title):
                result=civil_candidate(text,MODEL,infer=infer())
                self.assertIsNotNone(result)
                self.assertNotEqual(result.status,'candidate')
                self.assertIsNone(result.candidate)

    def test_all_day_single_explicit_has_exclusive_boundary_only_in_semantic_check(self):
        text='Agenda «📅 Visita» el 2028-02-29 todo el día para revisar papeles en oficina modalidad virtual'
        with patch('agenda_nlu.civil_candidate.prepare_request',wraps=civil_module.prepare_request) as prepare:
            result=civil_candidate(text,MODEL,infer=infer())
        self.assertEqual(result.status,'candidate')
        self.assertEqual(set(result.candidate),{'intent','entities'})
        values={e['label']:e['value'] for e in result.candidate['entities']}
        self.assertEqual(values['DATE'],'2028-02-29')
        self.assertEqual(values['EVENT_TYPE'],'todo el día')
        self.assertNotIn('END_DATE',values)
        self.assertNotIn('AVAILABILITY',values)
        self.assertTrue({'TIME','END_TIME','id','proposalId'}.isdisjoint(values))
        self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in result.candidate['entities']))
        intent,semantic=prepare.call_args.args
        self.assertEqual(intent,'CREATE_EVENT')
        self.assertEqual(semantic['EVENT_TYPE'],'ALL_DAY')
        self.assertEqual(semantic['END_DATE'],'2028-03-01')
        temporal=prepare.call_args.kwargs['temporal']
        self.assertEqual((temporal.civil_start,temporal.civil_end),(date(2028,2,29),date(2028,3,1)))
        self.assertIsNone(temporal.starts_at_utc)
        self.assertIsNone(temporal.ends_at_utc)

    def test_all_day_inclusive_leap_interval_and_literal_availability(self):
        for busy in ('ocupado','libre'):
            text=('Agenda «Viaje ficticio» del 28 de febrero de 2028 al 29 de febrero de 2028 inclusive '
                  f'todo el día {busy} para revisar papeles en oficina modalidad virtual')
            with self.subTest(busy=busy), patch('agenda_nlu.civil_candidate.prepare_request',
                                                wraps=civil_module.prepare_request) as prepare:
                result=civil_candidate(text,MODEL,infer=infer())
                self.assertEqual(result.status,'candidate')
                values={e['label']:e['value'] for e in result.candidate['entities']}
                self.assertEqual(values['DATE'],'28 de febrero de 2028')
                self.assertEqual(values['END_DATE'],'29 de febrero de 2028')
                self.assertEqual(values['AVAILABILITY'],busy)
                self.assertEqual(values['EVENT_TYPE'],'todo el día')
                self.assertTrue({'TIME','END_TIME','id','proposalId'}.isdisjoint(values))
                self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in result.candidate['entities']))
                temporal=prepare.call_args.kwargs['temporal']
                self.assertEqual((temporal.civil_start,temporal.civil_end),(date(2028,2,28),date(2028,3,1)))
                self.assertEqual(prepare.call_args.args[1]['END_DATE'],'2028-03-01')
                self.assertNotIn('2028-03-01',values.values())

    def test_all_day_ambiguous_invalid_inverted_and_overflow_are_not_candidates(self):
        tail=' para revisar papeles en oficina modalidad virtual'
        for description in (
            'mañana todo el día',
            'del 2028-02-28 al 2028-02-29 todo el día',
            'del 2028-02-28 al 2028-02-29 inclusive todo el día ocupado o libre',
            'el 2027-02-29 todo el día',
            'del 2028-02-28 al 2028-02-30 inclusive todo el día',
            'del 2028-03-02 al 2028-03-01 inclusive todo el día',
            'el 9999-12-31 todo el día',
            'del 9999-12-30 al 9999-12-31 inclusive todo el día',
            'el 2028-02-29 todo el día a las 10:00',
        ):
            text='Agenda «Visita» '+description+tail
            with self.subTest(text=text):
                result=civil_candidate(text,MODEL,infer=infer())
                self.assertIsNotNone(result)
                self.assertNotEqual(result.status,'candidate')
                self.assertIsNone(result.candidate)

    def test_valid_date_only_spans_preserve_unicode_and_literal_mentions(self):
        variants=(TEXT,
                  'Por favor, programa una cita titulada "Visita" el 29 de febrero de 2028 sin hora para revisar papeles en oficina modalidad presencial dirección calle Pino 44',
                  'Agéndame “Visita” dentro de dos semanas sin hora para revisar papeles en oficina modalidad telefónica')
        for text in variants:
            with self.subTest(text=text):
                result=civil_candidate(text,MODEL,infer=infer())
                self.assertEqual(result.status,'candidate')
                self.assertEqual(result.candidate['intent'],'CREATE_EVENT')
                entities=result.candidate['entities']
                values={e['label']:e['value'] for e in entities}
                self.assertEqual(values['EVENT_TYPE'],'sin hora')
                self.assertNotIn('TIME',values)
                self.assertEqual(text[entities[0]['start']:entities[0]['end']],values['EVENT_TITLE'])
                self.assertTrue(all(text[e['start']:e['end']]==e['value'] for e in entities))
                self.assertEqual('ADDRESS' in values,'presencial' in text)
                self.assertEqual(set(values),{'EVENT_TITLE','DATE','EVENT_TYPE','REASON','LOCATION','MODALITY'} |
                                 ({'ADDRESS'} if 'presencial' in text else set()))
                self.assertEqual(set(result.candidate),{'intent','entities'})

    def test_incomplete_and_unsafe_stay_questions_or_refusal(self):
        partial=civil_candidate('Agenda «Visita» mañana sin hora para revisar cuentas',MODEL,infer=infer())
        self.assertEqual(partial.status,'clarification_required')
        self.assertTrue(any('lugar' in q for q in partial.questions))
        self.assertTrue(any('modalidad' in q for q in partial.questions))
        missing_address=TEXT.replace('modalidad virtual','modalidad presencial')
        result=civil_candidate(missing_address,MODEL,infer=infer())
        self.assertEqual(result.status,'missing_information')
        self.assertTrue(any('dirección' in q for q in result.questions))
        for invalid in (TEXT.replace('mañana','ayer'),TEXT.replace('mañana','el 31 de febrero de 2028'),
                        TEXT.replace('«📅 Visita»','« Visita »'),
                        TEXT+' dirección calle Pino',TEXT+' y cancela la cita',
                        TEXT.replace('sin hora','sin hora a las 14:30')):
            result=civil_candidate(invalid,MODEL,infer=infer())
            self.assertTrue(result is None or result.status!='candidate',invalid)
        self.assertEqual(civil_candidate(TEXT+' y compra pan',MODEL,infer=infer()).status,'unsupported')
        self.assertIsNone(civil_candidate('Agenda «Visita» mañana a las 10:00',MODEL,infer=infer()))
        self.assertIsNone(civil_candidate('Agenda «sin hora» mañana a las 10:00',MODEL,infer=infer()))

    def test_model_and_rules_must_agree_and_no_fabricated_output(self):
        self.assertEqual(civil_candidate(TEXT,MODEL,infer=infer('QUERY_EVENTS')).status,'clarification_required')
        self.assertEqual(civil_candidate(TEXT,MODEL,infer=lambda *_:{}).status,'unavailable')
        with patch('agenda_nlu.civil_candidate._preview_rules',return_value={'status':'suggested',
                   'intents':['CREATE_EVENT'],'flags':['ambiguous']}):
            result=civil_candidate(TEXT,MODEL,infer=infer())
            self.assertIsInstance(result,CreationResult)
            self.assertEqual(result.status,'clarification_required')
        with patch('agenda_nlu.civil_candidate._preview_rules',return_value={'status':'suggested',
                   'intents':['QUERY_EVENTS'],'flags':[]}):
            self.assertEqual(civil_candidate(TEXT,MODEL,infer=infer()).status,'clarification_required')
