import os
import unittest

from agenda_nlu.clock_boundary import refine_clock
from agenda_nlu.literal_bio import VERSION


def entity(text, label, value, start=0):
    offset = text.index(value, start)
    return dict(label=label, start=offset, end=offset + len(value), text=value)


def creation(*entities):
    return dict(status="experimental_candidate", intent="CREATE_EVENT", confidence=0.9,
                entity_source="crf", entities=list(entities))


class ClockBoundaryTests(unittest.TestCase):
    def test_extends_literal_time_and_preserves_other_fields(self):
        text = "Agenda una visita al planetario mañana a las 7 en punto de la mañana."
        title = entity(text, "EVENT_TITLE", "visita al planetario")
        day = entity(text, "DATE", "mañana")
        approximate = entity(text, "TIME", "a las 7")
        spurious = entity(text, "DATE", "mañana", approximate["end"])
        frame = creation(title, day, approximate, spurious)

        refined = refine_clock(text, frame)

        self.assertEqual(refined, dict(
            frame, entities=[title, day, entity(text, "TIME", "a las 7 en punto de la mañana")],
            entity_source=VERSION, rule="literal_clock_boundary_v1",
        ))
        self.assertEqual(frame, creation(title, day, approximate, spurious))
        self.assertIs(refine_clock(text, refined), refined)

    def test_preserves_date_without_an_independent_day(self):
        for text in (
            "Agenda una visita a las 7 en punto de la mañana.",
            "Agenda desayuno por la mañana a las 7 en punto de la mañana.",
        ):
            with self.subTest(text=text):
                time = entity(text, "TIME", "a las 7")
                date = entity(text, "DATE", "mañana", time["end"])
                frame = creation(time, date)
                self.assertIs(refine_clock(text, frame), frame)

    def test_short_time_requires_one_literal_occurrence_and_no_entity_conflict(self):
        text = "Programa un taller el jueves a las 4 en punto de la tarde."
        time = entity(text, "TIME", "a las 4")
        day = entity(text, "WEEKDAY", "jueves")
        for frame in (
            creation(day),
            creation(day, time, time),
            creation(day, dict(time, text="a las 5")),
            creation(day, time, entity(text, "LOCATION", "la tarde")),
            creation(day, time, entity(text, "DATE", "tarde")),
            dict(creation(day, time), intent="UPDATE_EVENT"),
            dict(creation(day, time), status="unavailable"),
        ):
            with self.subTest(frame=frame):
                self.assertIs(refine_clock(text, frame), frame)

    def test_preserves_ambiguous_and_external_requests(self):
        for text in (
            "No agendes una visita a las 7 en punto de la mañana.",
            "Agenda una visita sin niños a las 7 en punto de la mañana.",
            "Agenda «Una visita» mañana a las 7 en punto de la mañana.",
            "Agenda una visita y cancela otra a las 7 en punto de la mañana.",
            "Agenda una visita o un ensayo a las 7 en punto de la mañana.",
            "Agenda una visita a las 6 a las 7 en punto de la mañana.",
            "Agenda una visita; envía un correo a las 7 en punto de la mañana.",
            "Programa en Python a las 7 en punto de la mañana.",
            "Agenda una visita a las 7 en punto de la mañana en el centro.",
        ):
            with self.subTest(text=text):
                frame = creation(entity(text, "TIME", "a las 7"))
                self.assertIs(refine_clock(text, frame), frame)

    @unittest.skipUnless(os.getenv("AGENDA_CLOCK_BOUNDARY_REAL_TEST") == "1", "requires saved INT8 and CRF artifacts")
    def test_real_v2_and_challenger_frames(self):
        from agenda_nlu.auto_pipeline import check, read
        from agenda_nlu.clock_challenger import DIAGNOSTICS, challenger
        from agenda_nlu.integral_evaluation import ARTIFACTS, DOCS
        from agenda_nlu.integral_turn import components, predictors, strategy
        from agenda_nlu.pilot import digest

        report = read(DOCS / "EVIDENCIA-SISTEMA-HORA.json")
        check(report["components"], components())
        check(report["diagnostics"]["cases"], [list(case) for case in DIAGNOSTICS])
        decoder = report["decoder"]
        raw = (ARTIFACTS / "frame-cycles" / decoder["directory"] / "entities.crfsuite").read_bytes()
        check(digest(raw), decoder["crf_sha256"])
        models = predictors(ARTIFACTS, int8=True)
        systems = {"V2": strategy(models, literal=True), "challenger": challenger(models, raw)}
        for name, (directory, predict) in systems.items():
            for text, expected in DIAGNOSTICS:
                with self.subTest(system=name, text=text):
                    frame = predict(directory, text)
                    expected_time = entity(text, "TIME", expected)
                    self.assertEqual(frame["intent"], "CREATE_EVENT")
                    self.assertNotIn(expected_time, frame["entities"])
                    refined = refine_clock(text, frame)
                    self.assertEqual(refined["intent"], "CREATE_EVENT")
                    self.assertEqual(refined["entity_source"], VERSION)
                    self.assertEqual(refined["rule"], "literal_clock_boundary_v1")
                    self.assertEqual([e for e in refined["entities"] if e["label"] == "TIME"], [expected_time])
                    others = [e for e in frame["entities"] if e["label"] != "TIME" and e["end"] <= expected_time["start"]]
                    self.assertEqual([e for e in refined["entities"] if e["label"] != "TIME"], others)
