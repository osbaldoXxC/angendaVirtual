from copy import deepcopy
from unittest import TestCase
from unittest.mock import Mock, patch

from agenda_nlu.bio_alignment import EntitySpan
from agenda_nlu.bio_revision import revised
from agenda_nlu.integral_evaluation import choose
from agenda_nlu.integral_turn import combine, run
from agenda_nlu.literal_bio import VERSION, hybrid, literal_entities, refine, shape


def candidate(intent, entities=None):
    return dict(status="experimental_candidate", intent=intent, confidence=.92,
                entities=entities or [], entity_source="crf")


class LiteralTests(TestCase):
    def test_venue_role_needs_exact_matching_offsets_and_one_target(self):
        for target in ("el teatro azul", "la reunión de lectura", "la sala y el patio"):
            text = "Corrige el sitio de mi cita de cocina por " + target
            kind, slots = shape(text)
            old = candidate(kind, [slots[0], dict(slots[1], label="EVENT_REFERENCE")])
            result = refine(text, old)
            if target == "el teatro azul":
                self.assertEqual(result["entities"], slots)
                self.assertEqual(result["rule"], "literal_venue")
                old["entities"][1]["start"] += 1
                self.assertIs(refine(text, old), old)
            else:
                self.assertIs(result, old)

    def test_time_first_and_fronted_date_do_not_resolve_calendar_ids(self):
        for text, kind, labels in (
            ("El martes próximo, agenda cocina a las 18:20 en aula dos", "CREATE_EVENT",
             ["DATE", "EVENT_TITLE", "TIME", "LOCATION"]),
            ("¿Tengo libres las 10:45 el jueves que viene?", "CHECK_AVAILABILITY", ["TIME", "DATE"]),
            ("Verifica si hay espacio el primer día de mayo", "CHECK_AVAILABILITY", ["DATE"]),
        ):
            result = refine(text, candidate(kind))
            self.assertEqual([e["label"] for e in result["entities"]], labels)
            self.assertTrue(all(set(e) == {"start", "end", "label", "text"} for e in result["entities"]))
        self.assertIsNone(shape("No tengo libres las 10:45 el jueves que viene"))

    def test_original_unicode_offsets_and_bio(self):
        text = "Agéndame poesía mañana a las 18:40 en Café Azul"
        result = refine(text, candidate("CREATE_EVENT"))
        self.assertEqual(result["entity_source"], VERSION)
        spans = result["entities"]
        self.assertEqual([(s["label"], text[s["start"]:s["end"]]) for s in spans],
                         [("EVENT_TITLE", "poesía"), ("DATE", "mañana"),
                          ("TIME", "18:40"), ("LOCATION", "Café Azul")])
        for invalid in ([EntitySpan(9, 13, "DATE")], [EntitySpan(9, 15, "DATE")]*2):
            with self.assertRaises(ValueError):
                literal_entities(text, invalid)

    def test_abstain_on_ambiguity_external_and_compound(self):
        for text in ("No agendes el taller mañana", "Agenda café o té mañana",
                     "Agenda curso mañana; cancela otra cita", "Compra boletos",
                     "Agenda curso mañana\n", "a"*513, None):
            self.assertIsNone(shape(text))
        title = "Agéndame poesía mañana"
        for old in (candidate("OUT_OF_SCOPE"), candidate("QUERY_EVENTS"),
                    candidate("CREATE_EVENT", [dict(label="END_TIME")]),
                    candidate("CREATE_EVENT", [dict(label="DATE")]*2)):
            self.assertIs(refine(title, old), old)

    def test_no_inherited_mutation_score_on_explicit_query(self):
        result = refine("Busca mi clase de pintura en Café Azul", candidate("UPDATE_EVENT"))
        self.assertEqual(result["intent"], "QUERY_EVENTS")
        self.assertNotIn("confidence", result)
        self.assertEqual(refine("No, no confirmo esa propuesta.", candidate("CONFIRM_ACTION"))["intent"],
                         "REJECT_ACTION")
        self.assertEqual(refine("Quizás", candidate("CONFIRM_ACTION"))["status"], "unavailable")

    def test_interval_requires_both_exact_clocks(self):
        text = "¿Estoy libre entre las 09:15 y las 12:20?"
        spans = [EntitySpan(text.index(v), text.index(v)+5, "TIME") for v in ("09:15", "12:20")]
        old = candidate("CHECK_AVAILABILITY", literal_entities(text, spans))
        result = refine(text, old)
        self.assertEqual([e["label"] for e in result["entities"]], ["TIME", "END_TIME"])
        old["entities"].pop()
        self.assertIs(refine(text, old), old)

    def test_refusal_and_disagreement_do_not_create(self):
        other = Mock(return_value=candidate("UPDATE_EVENT"))
        directory, predict = hybrid(combine(("a", lambda *_: candidate("CREATE_EVENT")), ("b", other)))
        self.assertEqual(predict(directory, "Compra boletos")["intent"], "OUT_OF_SCOPE")
        other.assert_not_called()
        self.assertEqual(predict(directory, "Agenda poesía mañana")["status"], "unavailable")
        other.return_value = candidate("OUT_OF_SCOPE")
        self.assertEqual(predict(directory, "Agenda poesía mañana")["intent"], "OUT_OF_SCOPE")
        with self.assertRaises(ValueError):
            predict("wrong", "Agenda poesía mañana")

    def test_host_input_rejected_before_model_loading(self):
        with patch("agenda_nlu.integral_turn.predictors") as load:
            for payload in ({}, {"text": 1}, {"text": "Consulta mis citas hoy", "actor": "x"},
                            {"text": " "}, {"text": "a\nb"}, {"text": "x"*513}):
                self.assertEqual(run(payload, None)["status"], "clarification_required")
            self.assertEqual(run({"text": "Consulta mis citas hoy; compra boletos"}, None)["status"],
                             "unsupported")
            load.assert_not_called()


class RevisionTests(TestCase):
    def row(self, **overrides):
        value = "a las 09:15"
        text = "Agenda poesía " + value
        row = dict(source="curated-es-v2/agreement", split="train", text=text, reviewed_by_human=False,
                   intent="CREATE_EVENT", entities=[dict(label="TIME", start=text.index(value),
                                                        end=len(text), value=value)])
        return dict(row, **overrides)

    def test_copy_trace_and_idempotence(self):
        rows = [self.row(), self.row(split="validation"), self.row(reviewed_by_human=True),
                self.row(source="another_source")]
        snapshot = deepcopy(rows)
        output, changes = revised(rows)
        self.assertEqual(rows, snapshot)
        self.assertEqual(output[1:], rows[1:])
        self.assertEqual(changes["changed_rows"], 1)
        self.assertEqual(output[0]["entities"][0]["value"], "09:15")
        self.assertFalse(output[0]["reviewed_by_human"])
        self.assertEqual(len(output[0]["boundary_revision"]["previous_sha256"]), 64)
        self.assertEqual(revised(output)[0], output)
        self.assertEqual(revised(output)[1]["changed_rows"], 0)

    def test_rejects_invalid_or_protected_input(self):
        for split in ("test", "holdout"):
            with self.assertRaises(ValueError):
                revised([self.row(split=split)])
        invalid = self.row()
        invalid["entities"][0]["start"] = 0
        with self.assertRaises((AssertionError, ValueError, RuntimeError)):
            revised([invalid])

    def test_better_total_cannot_hide_a_lost_frame_or_parity_failure(self):
        def scores(indices, changed=0):
            panel = dict(rows=3, exact_indices=indices, changed_int8=changed, by_intent={},
                         metrics=dict(intent_correct=3, exact_frames=len(indices), exact_entities=len(indices),
                                      entity_micro_f1=len(indices)/3))
            return dict(panels={"sample": panel}, checks={"refusal": 1}, extra_int8_changes=0)
        old = scores([0])
        self.assertEqual(choose(old, scores([1, 2]))["preferred"], "incumbent")
        self.assertEqual(choose(old, scores([0, 2], 1))["preferred"], "incumbent")
        self.assertEqual(choose(old, scores([0, 2]))["preferred"], "hybrid")
