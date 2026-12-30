import json
import os
import subprocess
import sys
import unittest
from functools import partial
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
from agenda_nlu.creation_candidate import CreationResult
from agenda_nlu.dictated_creation import dialogue_kind
from agenda_nlu.experimental_cli import preview_text
from agenda_nlu.scope_policy import REFUSAL
from agenda_nlu.text_turn import interpret, _interpret

TEXT='Crea una cita titulada "Revisión" el 2028-05-20 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12'
MODEL=Path('fixture')


class TextTurnTest(unittest.TestCase):
    def test_a_person_in_a_visit_is_part_of_the_description(self):
        def create(*_):
            return {"status": "experimental_candidate", "intent": "CREATE_EVENT"}

        base = "Hola, quiero una cita para mañana a las diez de la mañana en Los Amparos"
        for suffix in (" con Luis Pérez.", " para este cliente."):
            self.assertEqual(_interpret(base + suffix, MODEL, create), {
                "status": "clarification_required",
                "questions": ["¿Cuál es el motivo de la cita?"],
            })
        completed = (
            "Crea una cita titulada «Visita» el 2026-06-13 a las 11:00 durante 30 minutos, "
            "motivo: Revisar el contrato con Luis Pérez, lugar: Los Amparos, "
            "modalidad: presencial, dirección: Calle Roble 24"
        )
        result = _interpret(completed, MODEL, create)
        self.assertEqual(result["status"], "candidate")
        fields = {entity["label"]: entity["value"]
                  for entity in result["candidate"]["entities"]}
        self.assertEqual(fields["REASON"], "Revisar el contrato con Luis Pérez")
        self.assertEqual(fields["TIME"], "11:00")
        self.assertEqual(fields["LOCATION"], "Los Amparos")
        self.assertEqual(fields["ADDRESS"], "Calle Roble 24")

    def test_restaurant_question_respects_ambiguous_period_and_intent(self):
        def create(*_):
            return {"status": "experimental_candidate", "intent": "CREATE_EVENT"}
        sentence = "quiero una cita para mañana alas 10 en un restaurante"
        for fragment in ("alas 10", "a las diez", ""):
            self.assertEqual(_interpret(sentence.replace("alas 10", fragment), MODEL, create), {
                "status": "clarification_required", "questions": ["¿A qué hora quieres ir?"]})
        for fragment in ("a las diez de la mañana", "a las 22:00"):
            self.assertEqual(_interpret(sentence.replace("alas 10", fragment), MODEL, create), {
                "status": "clarification_required", "questions": ["¿Cuál es el motivo de la cita?"]})
        self.assertEqual(_interpret("quiero una cita mañana a las diez de la mañana", MODEL, create),
                         {"status": "clarification_required", "questions": ["¿Dónde será la cita?"]})
        wrong = lambda *_: {"status": "experimental_candidate", "intent": "QUERY_EVENTS"}
        self.assertNotEqual(_interpret(sentence, MODEL, wrong).get("questions"), ["¿A qué hora quieres ir?"])
        for text in ("no " + sentence, sentence + " y cancela mi otra cita", "confirmo"):
            self.assertNotEqual(_interpret(text, MODEL, create)["status"], "candidate")

    def test_visit_asks_one_question_without_inferring_an_hour_or_visibility(self):
        def create(*_):
            return {"status":"experimental_candidate","intent":"CREATE_EVENT"}
        visit = "puedes crear una cita para mañana a las diez once y engullir llega al registro público a por una acta de nacimiento"
        for text in (visit, "Crea una cita mañana a las diez en la clínica para una revisión",
                     "Quiero agendar una cita para mañana en la oficina para recoger documentos"):
            self.assertEqual(_interpret(text, MODEL, create), {
                "status":"clarification_required","questions":["¿A qué hora quieres ir?"]}, text)
        complete_clock = "Crea una cita mañana a las diez de la mañana en la clínica para una revisión"
        self.assertEqual(_interpret(complete_clock, MODEL, create), {
            "status":"clarification_required","questions":["¿Cómo será la cita?"]})
        wrong = lambda *_: {"status":"experimental_candidate","intent":"QUERY_EVENTS"}
        self.assertNotEqual(_interpret(visit, MODEL, wrong)["questions"], ["¿A qué hora quieres ir?"])
        for fragment in ("mañana a las diez", "hoy a las diez", "no a las diez", "cada semana"):
            result = _interpret(visit.replace("a las diez once y engullir llega",fragment), MODEL, create)
            self.assertEqual(result["status"],"clarification_required")
            self.assertNotEqual(result["questions"],["¿A qué hora quieres ir?"])
        self.assertEqual(_interpret(visit+" y compra un boleto",MODEL,create)["status"], "unsupported")

    def test_spoken_date_first_recognizes_one_clock_and_asks_for_details(self):
        def create(*_):
            return {"status":"experimental_candidate","intent":"CREATE_EVENT"}
        text = "hola crea una cita para mañana alas 10 de la mañana voy a ir a ver ami hermano alas 10 de la mañana"
        for phrase in (text, text.replace("hola", "¡Hola, Ari!").replace("alas","a las"),
                       "Agenda una cita para mañana a las diez de la mañana para visitar a mi familia",
                       "Crea una cita mañana a las 10:00 para visitar a mi familia a las diez de la mañana"):
            result = _interpret(phrase, MODEL, create)
            self.assertEqual(result, {"status":"clarification_required","questions":[
                "Entendí que la cita es mañana a las 10:00. ¿Dónde será?",
                "¿La cita es presencial, virtual o telefónica?"]}, phrase)
        conflict = text.rsplit("10",1)[0]+"11 de la mañana"
        self.assertIn("dos horas", _interpret(conflict, MODEL, create)["questions"][0])
        ambiguous = text.replace("10 de la mañana","10")
        self.assertIn("22:00", _interpret(ambiguous, MODEL, create)["questions"][0])
        self.assertEqual(_interpret(text+" y compra boletos", MODEL, create)["status"],"unsupported")
        for unsafe in (text+" mañana",text+" no",text+" a las 11:00"):
            result = _interpret(unsafe, MODEL, create)
            self.assertEqual(result["status"],"clarification_required")
            self.assertNotIn("Entendí", result["questions"][0])

    def test_baseline_preview_reuses_selected_turn_predictor(self):
        with patch("agenda_nlu.weak_training.turn_predictor") as factory:
            factory.return_value.return_value = {"status":"experimental_candidate","intent":"CREATE_EVENT"}
            phrase = "Necesito crear una cita mañana"
            self.assertEqual(interpret(phrase, MODEL)["status"],"clarification_required")
            factory.return_value.assert_called_once_with(MODEL,phrase)
            factory.return_value.side_effect = OSError("model unavailable")
            self.assertEqual(interpret(phrase, MODEL)["status"],"unavailable")

    def test_negated_confirmation_is_a_rejection_without_action(self):
        def unexpected(*args):
            self.fail('A proposal reply must not reach general inference')

        contextless = {'status': 'clarification_required',
                       'questions': ['¿Puedes aclarar a qué cita o propuesta te refieres?']}
        misleading = lambda _: {'status': 'experimental_candidate', 'intent': 'CONFIRM_ACTION'}
        for text in ('No, no confirmo esa propuesta.', 'No confirmo la propuesta.', 'No confirmo'):
            with self.subTest(text=text):
                self.assertEqual(dialogue_kind(text), 'REJECT_ACTION')
                self.assertEqual(_interpret(text, MODEL, unexpected, unexpected, dialogue=misleading), contextless)

        self.assertEqual(dialogue_kind('Sí, confirmo esa propuesta.'), 'CONFIRM_ACTION')
        self.assertEqual(_interpret('Sí, confirmo esa propuesta.', MODEL, unexpected, unexpected), contextless)

    def test_negated_confirmation_clarifies_the_batch_but_preserves_quoted_titles(self):
        def unexpected(*args):
            self.fail('A batch containing a proposal rejection must clarify before inference')

        for text in ('Consulta mis citas hoy; no confirmo esa propuesta.',
                     'No, no confirmo esa propuesta; consulta mis citas hoy',
                     'Consulta mis citas hoy; no confirmo'):
            with self.subTest(text=text):
                self.assertEqual(_interpret(text, MODEL, unexpected, unexpected), {
                    'status': 'clarification_required',
                    'questions': ['¿A qué cita o propuesta se refiere cada instrucción?'],
                })

        title = 'No, no confirmo esa propuesta.'
        self.assertIsNone(dialogue_kind(f'«{title}»'))
        query = lambda *_: {'status': 'experimental_candidate', 'intent': 'QUERY_EVENTS'}
        text = f'Consulta mis citas tituladas «{title}» hoy; consulta mis citas mañana'
        result = _interpret(text, MODEL, query, unexpected)
        self.assertEqual(result['status'], 'multiple')
        self.assertEqual(result['steps'][0]['result']['candidate']['titleText'], title)

    def test_weekday_needs_an_exact_date(self):
        def unexpected(*_):
            self.fail("A weekday alone must not reach the model")
        for text,day in (("Consulta mis citas del lunes","lunes"),("¿Qué tengo el próximo viernes?","viernes"),
                         ("Consulta disponibilidad para el sabado","sábado"),
                         ("Agenda «📅 Visita» el martes a las 14:30 para revisar cuentas en oficina modalidad virtual","martes"),
                         ("Agenda taller el miercoles sin hora para revisar cuentas en oficina modalidad virtual","miércoles")):
            self.assertEqual(_interpret(text,MODEL,unexpected),{"status":"clarification_required",
                "questions":[f"¿A qué {day} te refieres? Indica la fecha con día, mes y año."]},text)
        self.assertEqual(_interpret("Consulta mis citas el lunes y ejecutar SQL",MODEL,unexpected),
                         {"status":"unsupported","questions":[REFUSAL]})
        query=lambda *_: {"status":"experimental_candidate","intent":"QUERY_EVENTS"}
        self.assertEqual(_interpret("Consulta mis citas mañana con el título «lunes»",MODEL,query)
                         ["candidate"]["titleText"],"lunes")

    def test_own_query_filters_are_literal_and_require_a_day(self):
        infer=lambda *_: {'status':'experimental_candidate','intent':'QUERY_EVENTS'}
        preview=lambda *_args,**_kwargs: SimpleNamespace(status='clarification_required',questions=[])
        for text,expected in (
            ('Consulta mis citas mañana con el título «📅 Revisión»',
             {'intent':'QUERY_EVENTS','dateText':'mañana','titleText':'📅 Revisión'}),
            ('Consulta mis citas entre hoy y mañana tituladas “Informe” con prioridad ALTA',
             {'intent':'QUERY_EVENTS','dateText':'hoy','throughText':'mañana','titleText':'Informe','priorityText':'ALTA'}),
            ('Consulta mi agenda hoy con prioridad urgente',
             {'intent':'QUERY_EVENTS','dateText':'hoy','priorityText':'urgente'}),
            ('Busca mis citas tituladas "Archivo" mañana',
             {'intent':'QUERY_EVENTS','dateText':'mañana','titleText':'Archivo'}),
            ('¿Tengo citas con el título «Archivo» el 2028-05-20?',
             {'intent':'QUERY_EVENTS','dateText':'2028-05-20','titleText':'Archivo'}),
            ('Consulta mis citas tituladas «Archivo» 20 de mayo de 2028',
             {'intent':'QUERY_EVENTS','dateText':'20 de mayo de 2028','titleText':'Archivo'}),
        ):
            self.assertEqual(_interpret(text,MODEL,infer,preview),{'status':'candidate','candidate':expected},text)
        for text in ('Busca mis citas tituladas «Archivo»',
                     'Consulta mis citas con el título «Archivo»',
                     'Consulta mis citas con prioridad alta'):
            self.assertEqual(_interpret(text,MODEL,infer,preview),
                             {'status':'clarification_required','questions':['¿Qué día quieres consultar?']})
        for text in ('Consulta mis citas hoy tituladas « Informe»',
                     'Consulta mis citas hoy tituladas «Informe »',
                     'Consulta mis citas hoy tituladas «'+('😀'*129)+'»',
                     'Consulta mis citas hoy tituladas «A; B»',
                     'Consulta mis citas hoy con prioridad alta con prioridad baja',
                     'Busca mis citas tituladas «Archivo» hoy con prioridad alta',
                     'Consulta disponibilidad hoy con prioridad alta'):
            self.assertNotEqual(_interpret(text,MODEL,infer,preview)['status'],'candidate',text)
        boundary='😀'*128
        self.assertEqual(_interpret('Busca mis citas tituladas «'+boundary+'» hoy',MODEL,infer,preview)
                         ['candidate']['titleText'],boundary)
        mismatch=lambda *_: {'status':'experimental_candidate','intent':'CREATE_EVENT'}
        self.assertEqual(_interpret('Consulta mis citas hoy con prioridad alta',MODEL,mismatch,preview)['status'],
                         'clarification_required')

    def test_queries_keep_both_endpoints_without_inventing_a_date(self):
        infer=lambda *_: {"status":"experimental_candidate","intent":"QUERY_EVENTS"}
        for text,start,end in (
            ("¿Qué tengo entre hoy y mañana?", "hoy","mañana"),
            ("Consulta mis citas del 12 de marzo de 2028 al 16 de marzo de 2028",
             "12 de marzo de 2028","16 de marzo de 2028"),
            ("Consulta mi agenda desde hoy hasta pasado mañana","hoy","pasado mañana"),
            ("Consulta mis citas de ayer a hoy","ayer","hoy")):
            self.assertEqual(_interpret(text,MODEL,infer),{"status":"candidate","candidate":{
                "intent":"QUERY_EVENTS","dateText":start,"throughText":end}})
        for text in ("Consulta mis citas del 2028-04-02 al 2028-04-01",
                     "Consulta mis citas del 2028-02-01 al 2028-02-30"):
            self.assertEqual(_interpret(text,MODEL,infer)["status"],"clarification_required")
        mismatch=lambda *_: {"status":"experimental_candidate","intent":"CREATE_EVENT"}
        self.assertEqual(_interpret("Consulta mis citas de hoy a mañana",MODEL,mismatch)["status"],
                         "clarification_required")

    def test_dictated_title_requires_explicit_follow_up(self):
        def unexpected(*args, **kwargs):
            self.fail("No prediction may complete the title")
        for text, action in (("Por favor, da por realizada mi reunión","marcar como realizada"),
                             ("Marca como completada mi cita titulada revisión","marcar como realizada"),
                             ("Por favor cancela mi reunión titulada sesión de archivo","cancelar"),
                             ("Cancelar la cita","cancelar")):
            result = _interpret(text, MODEL, unexpected, unexpected)
            self.assertEqual(result, {"status":"clarification_required","questions":[
                f"¿Cuál es el título exacto de la cita que quieres {action}?"]})
        self.assertEqual(_interpret("Completa mi cita titulada visita y compra boletos", MODEL,
                                    unexpected, unexpected),{"status":"unsupported","questions":[REFUSAL]})

    def test_completion_requires_grammar_and_model_agreement(self):
        infer=lambda *_: {'status':'experimental_candidate','intent':'COMPLETE_EVENT'}
        preview=lambda *_: SimpleNamespace(status='clarification_required',questions=[])
        for text in ('Marca como realizada la cita «Revisión ficticia»',
                     'Por favor, completa mi reunión "Revisión ficticia".',
                     'Da por realizada «Revisión ficticia»',
                     'Marca como completada «Revisión ficticia»'):
            with self.subTest(text=text):
                self.assertEqual(_interpret(text,MODEL,infer,preview),
                    {'status':'candidate','candidate':{'intent':'COMPLETE_EVENT','title':'Revisión ficticia'}})
        mismatch=lambda *_: {'status':'experimental_candidate','intent':'CANCEL_EVENT'}
        self.assertEqual(_interpret('Completa «Revisión»',MODEL,mismatch,preview)['status'], 'clarification_required')
        self.assertEqual(_interpret('Completa «Revisión»',MODEL,lambda *_: {},preview)['status'], 'unavailable')
        for text in ('Marca como realizada la cita', 'Completa la cita'):
            self.assertIn('título exacto', _interpret(text,MODEL,infer,preview)['questions'][0])
        for text in ('No completes «Revisión»', 'Completa « Revisión»', 'Completa «Revisión »',
                     'Completa «Revisión» mañana', 'Completa «Revisión; otra»',
                     'Completa «Revisión» y luego no completes «Otra»'):
            self.assertNotEqual(_interpret(text,MODEL,infer,preview)['status'], 'candidate')

    def test_completion_segments_and_refusal(self):
        infer=lambda *_: {'status':'experimental_candidate','intent':'COMPLETE_EVENT'}
        preview=lambda *_: SimpleNamespace(status='clarification_required',questions=[])
        text='Completa «Primera» y completa «Segunda»'
        result=_interpret(text,MODEL,infer,preview)
        self.assertEqual(result['status'], 'multiple')
        self.assertEqual([text[s['start']:s['end']] for s in result['steps']],
                         ['Completa «Primera»', 'completa «Segunda»'])
        self.assertEqual([s['result']['candidate']['title'] for s in result['steps']], ['Primera','Segunda'])
        self.assertEqual(_interpret('; '.join(['Completa «Prueba»']*6),MODEL,infer,preview)['status'], 'split_required')
        self.assertEqual(_interpret('Completa «Prueba» y compra pan',MODEL,infer,preview)['status'], 'unsupported')

    def test_daily_paraphrases_and_missing_day(self):
        infer=lambda *_: {"status":"experimental_candidate","intent":"QUERY_EVENTS"}
        preview=lambda *_args: SimpleNamespace(status="clarification_required",questions=[])
        for text in ("¿Tengo citas mañana?", "¿Qué hay en mi agenda mañana?",
                     "¿Qué tengo programado para mañana?", "Dime qué citas tengo mañana",
                     "Quiero ver mis citas de mañana", "Consulta mi agenda para mañana"):
            self.assertEqual(_interpret(text,MODEL,infer),
                             {"status":"candidate","candidate":{"intent":"QUERY_EVENTS","dateText":"mañana"}})
        for missing in ("¿Tengo citas?", "¿Qué hay en mi agenda?", "Quiero ver mis citas"):
            self.assertEqual(_interpret(missing,MODEL,None),
                             {"status":"clarification_required","questions":["¿Qué día quieres consultar?"]})
        for bad in ("¿Tengo citas mañana o el viernes?", "¿Qué hay en mi agenda mañana por la tarde?",
                    "Quiero ver mis citas de mañana en la agenda de Juan", "Consulta mi agenda del 31 de abril de 2029"):
            self.assertEqual(_interpret(bad,MODEL,infer,preview)["status"],"clarification_required")

    def test_availability_emits_only_a_literal_day_after_agreement(self):
        def infer(_, text):
            return {"status":"experimental_candidate","intent":"CHECK_AVAILABILITY"}
        for phrase, day in (("Consulta la disponibilidad de mañana","mañana"),
                            ("Consulta disponibilidad del 29 de febrero de 2028","29 de febrero de 2028")):
            self.assertEqual(_interpret(phrase,MODEL,infer),
                             {"status":"candidate","candidate":{"intent":"CHECK_AVAILABILITY","dateText":day}})
            mismatch=lambda *_: {"status":"experimental_candidate","intent":"QUERY_EVENTS"}
            self.assertEqual(_interpret(phrase,MODEL,mismatch)["status"],"clarification_required")
        for missing in ("Consulta disponibilidad","Consulta disponibilidad del 31 de febrero de 2028"):
            self.assertEqual(_interpret(missing,MODEL,infer)["status"],"clarification_required")

    def test_missing_day_and_missing_title_never_become_proposals(self):
        for text, question in (("Consulta mis citas", "¿Qué día quieres consultar?"),
                               ("¿Qué tengo?", "¿Qué día quieres consultar?"),
                               ("Cancela mi cita", "¿Cuál es el título exacto de la cita que quieres cancelar?")):
            self.assertEqual(interpret(text, MODEL),
                             {"status": "clarification_required", "questions": [question]})
        self.assertEqual(interpret("Cancela mi cita; hazme una compra", MODEL),
                         {"status": "unsupported", "questions": [REFUSAL]})

    def test_spanish_full_dates_require_valid_day_and_query_intent(self):
        infer=lambda _model,_text: {'status':'experimental_candidate','intent':'QUERY_EVENTS'}
        preview=lambda *_args: SimpleNamespace(status='clarification_required',questions=[])
        for text, literal in [('¿Qué citas tengo el 29 de febrero de 2028?','29 de febrero de 2028'),
                              ('Consulta mis citas del 3 de mayo de 2029','3 de mayo de 2029')]:
            self.assertEqual(_interpret(text,MODEL,infer,preview),
                             {'status':'candidate','candidate':{'intent':'QUERY_EVENTS','dateText':literal}})
        for text in ('¿Qué citas tengo el 29 de febrero de 2029?',
                     'Consulta mis citas del 31 de abril de 2029',
                     'Consulta mis citas del 3 de mayo',
                     'Consulta mis citas del 3 de mayo de 2029 por favor'):
            self.assertNotEqual(_interpret(text,MODEL,infer,preview)['status'],'candidate')
        wrong=lambda *_args: {'status':'experimental_candidate','intent':'CREATE_EVENT'}
        self.assertEqual(_interpret('¿Qué citas tengo el 29 de febrero de 2028?',MODEL,wrong,preview)['status'],
                         'clarification_required')
    def test_single_and_multiple_keep_offsets(self):
        candidate={'intent':'CREATE_EVENT','entities':[]}
        with patch('agenda_nlu.text_turn.creation_candidate',return_value=CreationResult('candidate',candidate)):
            self.assertEqual(interpret(TEXT,MODEL),{'status':'candidate','candidate':candidate})
            text=TEXT+'; crea otra cita'
            result=interpret(text,MODEL)
            self.assertEqual(result['status'],'multiple')
            self.assertEqual([text[x['start']:x['end']] for x in result['steps']],[TEXT,'crea otra cita'])
            self.assertTrue(all(x['result']['status']=='candidate' for x in result['steps']))

    def test_quoted_title_at_segment_end_is_preserved(self):
        text='Cancela «Prueba»; crea otra cita'
        with patch('agenda_nlu.text_turn.cancellation_candidate',return_value={'intent':'CANCEL_EVENT','title':'Prueba'}), \
             patch('agenda_nlu.text_turn.creation_candidate',return_value=CreationResult('clarification_required',questions=('Indica los datos.',))):
            result=interpret(text,MODEL)
        self.assertEqual(result['status'],'multiple')
        self.assertEqual(text[result['steps'][0]['start']:result['steps'][0]['end']], 'Cancela «Prueba»')
        self.assertEqual(result['steps'][0]['result']['candidate']['title'],'Prueba')

    def test_refusal_and_ambiguous_context_are_not_partial(self):
        with patch('agenda_nlu.text_turn.creation_candidate',side_effect=AssertionError('must not infer')):
            result=interpret(TEXT+' y compra boletos',MODEL)
            self.assertEqual(result,{'status':'unsupported','questions':[REFUSAL]})
            result=interpret(TEXT+'; cancela esa cita',MODEL)
            self.assertEqual(result['status'],'clarification_required')
            self.assertNotIn('steps',result)
        self.assertEqual(interpret('consulta A; consulta B; consulta C; consulta D; consulta E; consulta F',MODEL)['status'],'split_required')

    def test_model_scope_rejection_discards_candidates_from_other_segments(self):
        external = 'sintetiza una novela'
        query = 'Consulta mis citas hoy con el título «Informe»'

        def infer(_, text):
            intent = 'OUT_OF_SCOPE' if text == external else 'QUERY_EVENTS'
            return {'status': 'experimental_candidate', 'intent': intent, 'confidence': .99, 'entities': []}

        previewer = partial(preview_text, infer=infer)
        self.assertEqual(_interpret(query, MODEL, infer, previewer), {
            'status': 'candidate',
            'candidate': {'intent': 'QUERY_EVENTS', 'dateText': 'hoy', 'titleText': 'Informe'},
        })
        for text in (external, f'{query}; {external}', f'{external}; {query}'):
            with self.subTest(text=text):
                self.assertEqual(_interpret(text, MODEL, infer, previewer),
                                 {'status': 'unsupported', 'questions': [REFUSAL]})

    @unittest.skipUnless(os.environ.get('AGENDA_SYNTHETIC_TEXT_MODEL')=='1','local model disabled')
    def test_real_model(self):
        from agenda_nlu.auto_pipeline import current_model, local_directory
        from agenda_nlu import weak_training
        model=current_model(local_directory()/'weak')
        with patch.object(weak_training,'load_artifact',wraps=weak_training.load_artifact) as load:
            result=interpret(TEXT+'; '+TEXT.replace('14:30','15:30'),model)
            self.assertEqual(result['status'],'multiple')
            self.assertEqual([step['result']['candidate']['intent'] for step in result['steps']],['CREATE_EVENT']*2)
            load.assert_called_once_with(model)

    def test_cli_rejects_before_loading_model(self):
        code='import sys; from unittest.mock import patch; from agenda_nlu.text_turn import main; '+ \
             "p=patch('agenda_nlu.auto_pipeline.current_model',side_effect=AssertionError('loaded')); p.start(); main()"
        result=subprocess.run([sys.executable,'-c',code],input=json.dumps({'text':'Compra boletos'}),
                              text=True,capture_output=True,encoding='utf-8',check=True)
        self.assertEqual(json.loads(result.stdout),{'status':'unsupported','questions':[REFUSAL]})
        self.assertEqual(result.stderr,'')


if __name__=='__main__': unittest.main()
