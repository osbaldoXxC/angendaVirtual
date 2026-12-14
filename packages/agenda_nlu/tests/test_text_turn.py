import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
from agenda_nlu.creation_candidate import CreationResult
from agenda_nlu.scope_policy import REFUSAL
from agenda_nlu.text_turn import interpret, _interpret

TEXT='Crea una cita titulada "Revisión" el 2028-05-20 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12'
MODEL=Path('fixture')


class TextTurnTest(unittest.TestCase):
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
