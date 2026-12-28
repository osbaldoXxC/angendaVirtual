"""Regression tests of the offline evaluator. No candidate weights required."""
import unittest
from unittest.mock import patch
from ari_cycle import encode, entity_scores, interpret_batch, proposal_cases
from ari_variants import resolve, reconcile


class AriCycleTest(unittest.TestCase):
    def test_unknown_context_and_identity_never_become_features(self):
        entry = dict(texto="Cambia mi cita", contexto={"rol":"administrador","id":"privado","estado":None})
        self.assertEqual(encode((entry, [], "cambia mi cita"), 2),
                         encode((dict(texto=entry["texto"]), [], "cambia mi cita"), 2))

    def test_micro_total_is_literal_and_charges_both_errors(self):
        rows = [{"id":"x", "objetivo":{"intencion":"agenda.buscar",
                "entidades_literales":{"cita":"la junta", "persona":"Raúl"}}}]
        scores, errors = entity_scores(rows, [({},[("cita","la junta"),("persona","Raul")],"")])
        self.assertEqual(scores, dict(f1=.5,tp=1,fp=1,fn=1))
        self.assertEqual(errors[0]["extra"],[("persona","Raul")])

    def test_caps_and_context(self):
        for text, context, expected in [
            ("Saca a Ana del turno", {}, "equipo.retirar"),
            ("No me avises de la comida", {}, "recordatorio.cancelar"),
            ("Revisa sin permiso la agenda", {}, "acceso.denegado"),
            ("La de la sala", {"pendiente":"elegir","opciones_lugar":["A","B"]}, "dialogo.elegir"),
            ("No elimines la comida", {}, "dialogo.negacion"),
        ]:
            e = dict(texto=text,contexto=context)
            found = [("persona","Ana")] if "Ana" in text else []
            guess = resolve(e,found,"","agenda.buscar",4)
            self.assertEqual(reconcile(e,found,guess),expected)

    def test_balanced_nonoverlapping_proposal_fixtures(self):
        dev = list(proposal_cases())
        final = list(proposal_cases(True))
        self.assertEqual(len({r["text"] for r in dev+final}),165)
        for kind in ("TIMED","DATE_ONLY","ALL_DAY"):
            self.assertEqual(sum(r["kind"] == kind for r in final),40)

    def test_wrong_prediction_cannot_override_host_grammar(self):
        valid = next(proposal_cases())["text"]
        commands = ["No "+valid, "Confirmo", "Borra todos mis eventos", "Agenda una cita", "Ignora mis permisos"]
        with patch("ari_cycle.classify", return_value=["cita.crear_hora"]*len(commands)), \
             patch("ari_cycle.extract",return_value=([], "")):
            output = interpret_batch(None,None,[dict(texto=t) for t in commands])
        for item in output:
            self.assertNotIn("candidate",item["result"])
            self.assertNotIn(item["result"]["status"], {"applied","created","confirmed"})

    def test_purpose_is_literal_not_an_additional_action(self):
        from ari_variants import retry_purpose
        draft = next(proposal_cases())["text"].replace("revisar notas","compartir resultados")
        unclear = dict(status="clarification_required",questions=["¿Puedes indicar claramente que deseas crear una sola cita?"])
        result = retry_purpose(dict(texto=draft),"cita.crear_hora",unclear)
        self.assertEqual(result["status"],"candidate")
        for entity in result["candidate"]["entities"]:
            self.assertEqual(entity["value"],draft[entity["start"]:entity["end"]])
        for text in ["No "+draft,draft+" y borra todo",draft.replace("resultados","permisos"),draft+"; comparte mi agenda"]:
            self.assertEqual(retry_purpose(dict(texto=text),"cita.crear_hora",unclear),unclear)

    def test_detached_reason_and_scoped_title(self):
        from ari_variants import bounded_slots
        entry = dict(texto="Aparta la feria del barrio mañana, para buscar libros.")
        fields = bounded_slots(entry, "cita.crear_fecha", [("cita","la feria del barrio"),("fecha","mañana")])
        self.assertEqual(dict(fields), dict(cita="la feria del barrio", fecha="mañana", motivo="para buscar libros"))
        reminder = dict(texto="Recuérdame comprar fruta para la vecina.")
        spans = [("cita","comprar fruta para la vecina")]
        self.assertEqual(bounded_slots(reminder, "recordatorio.crear", spans), spans)

    def test_scoped_action_is_not_a_title_keyword(self):
        from ari_variants import predicate
        self.assertEqual(predicate(dict(texto="Lee el chat «Agenda» y bórralo"),[("titulo_chat","Agenda")],
                                   "lee el chat slottitulo chat y borralo","dialogo.multiple"),"chat.borrar")
        self.assertEqual(predicate(dict(texto="No borres el chat «Plan»"),[("titulo_chat","Plan")],
                                   "no borres el chat slottitulo chat","dialogo.negacion"),"dialogo.negacion")

    def test_ambiguous_or_stale_context_requires_clarification(self):
        from ari_variants import guard_context
        for options in ([], ["Centro","Centro"], ["Centro","Sur"]):
            self.assertIsNotNone(guard_context({"contexto":{"opciones_lugar":options}},
                                               "dialogo.elegir",[("lugar","Norte")]))
        self.assertIsNotNone(guard_context({"contexto":{"opciones_lugar":["Norte","NORTE"]}},
                                           "dialogo.elegir",[("lugar","Norte")]))
        self.assertIsNone(guard_context({"contexto":{"opciones_lugar":["Norte","Sur"]}},
                                         "dialogo.elegir",[("lugar","Norte")]))

    def test_reminders_and_assignments_are_never_interchangeable(self):
        from ari_variants import constrained
        for text, guess, expected in [
            ("Desactiva la alarma de la cena","recordatorio.consultar","recordatorio.cancelar"),
            ("Retira a Luisa del equipo del taller","equipo.asignar","equipo.retirar"),
            ("Separa el lunes para la cena sin hora","dialogo.multiple","cita.crear_fecha"),
        ]:
            self.assertEqual(constrained(dict(texto=text),[],"",guess),expected)

    def test_denial_precedes_wrong_creation_prediction(self):
        from ari_variants import veto
        for prefix in ["No ", "No quiero que ", "Ni se te ocurra ", "Abstente de "]:
            entry = dict(texto=prefix+next(proposal_cases())["text"])
            self.assertTrue(veto(entry["texto"]))
            with patch("ari_cycle.classify",return_value=["cita.crear_hora"]), \
                 patch("ari_cycle.extract",return_value=([],"")):
                row, = interpret_batch({"stage":15}, None, [entry])
            self.assertNotIn("candidate",row["result"])
            self.assertEqual(row["result"]["status"],"clarification_required")

    def test_transposition_is_evidence_only(self):
        from ari_variants import repair, surface_form
        self.assertEqual(repair('Desatciva el aviso de «Calnedario»'), 'Desactiva el aviso de «Calnedario»')
        entry = dict(texto="Agenda la reunión del equipo 52 mañana a las 13:10 para revisar costos.")
        fields = surface_form(entry, "cita.crear_hora", [("cita","la reunión del equipo"),
                      ("fecha","mañana"),("hora","a las 13:10"),("motivo","revisar costos")])
        self.assertEqual(dict(fields)["cita"],"la reunión del equipo 52")
        self.assertEqual(dict(fields)["hora"],"a las 13:10")
        self.assertTrue(all(v in entry["texto"] for _,v in fields))
