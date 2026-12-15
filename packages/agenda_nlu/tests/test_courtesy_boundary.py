import unittest

from agenda_nlu.courtesy_boundary import refine_courtesy
from agenda_nlu.literal_bio import VERSION


def entity(text, label, value):
    start = text.index(value)
    return dict(label=label, start=start, end=start + len(value), text=value)


def creation(*entities):
    return dict(status="experimental_candidate", intent="CREATE_EVENT", confidence=0.9,
                entity_source="crf", entities=list(entities))


class CourtesyBoundaryTests(unittest.TestCase):
    def test_trims_terminal_courtesy_from_generic_places(self):
        cases = (
            ("Oye agenda revisión de póliza este jueves a las 15:30 con Estela en la oficina de seguros porfa.",
             "jueves", "a las 15:30", "Estela", "la oficina de seguros", "porfa"),
            ("Oye agenda entrevista de prácticas mañana a las 08:45 con Adriana en recepción porfa.",
             "mañana", "a las 08:45", "Adriana", "recepción", "porfa"),
            ("Agenda revisión mañana a las 09:00 con Elsa en la sala de juntas por favor.",
             "mañana", "a las 09:00", "Elsa", "la sala de juntas", "por favor"),
        )
        for text, day, time, person, place, courtesy in cases:
            with self.subTest(text=text):
                others = [entity(text, "DATE" if day == "mañana" else "WEEKDAY", day),
                          entity(text, "TIME", time), entity(text, "RELATED_PERSON", person)]
                location = dict(entity(text, "LOCATION", f"{place} {courtesy}"), extra="conservado")
                frame = creation(*others, location)
                shortened = dict(entity(text, "LOCATION", place), extra="conservado")
                refined = refine_courtesy(text, frame)
                self.assertEqual(refined, dict(frame, entities=[*others, shortened], entity_source=VERSION,
                                               rule="literal_courtesy_v1"))
                self.assertEqual(frame, creation(*others, location))
                self.assertIs(refine_courtesy(text, refined), refined)

    def test_separator_can_disambiguate_courtesy_after_a_proper_name(self):
        text = "Oye, agenda revisión mañana en Café Por Favor, porfa."
        frame = creation(entity(text, "LOCATION", "Café Por Favor, porfa"))
        self.assertEqual(refine_courtesy(text, frame)["entities"], [entity(text, "LOCATION", "Café Por Favor")])

    def test_keeps_names_and_required_words(self):
        for place in ("Café Por Favor", "Café Porfa", "café por favor", "centro porfa", "Porfa", "porfa",
                      "recepción por favor del edificio", "sala de juntas porfatal"):
            text = f"Agenda revisión mañana en {place}."
            with self.subTest(place=place):
                frame = creation(entity(text, "LOCATION", place))
                self.assertIs(refine_courtesy(text, frame), frame)

    def test_keeps_ambiguous_external_quoted_compound_or_negated_text(self):
        for text in (
            "Agenda en recepción porfa.",
            "No agendes revisión mañana en recepción porfa.",
            "Agenda revisión que jamás acepté en recepción porfa.",
            "Agenda revisión mañana en «recepción porfa».",
            "Agenda ‘Entrevista final’ mañana en recepción porfa.",
            "Agenda revisión y cancela la entrevista en recepción porfa.",
            "Agenda revisión; lleva los documentos a una entrevista en recepción porfa.",
            "Agenda revisión, cancela otra cita en recepción porfa.",
            "Programa en Python una tarea en recepción porfa.",
            "Agenda revisión mañana en recepción porfa y avísame.",
        ):
            with self.subTest(text=text):
                frame = creation(entity(text, "LOCATION", "recepción porfa"))
                self.assertIs(refine_courtesy(text, frame), frame)

    def test_requires_unique_valid_location_and_existing_creation(self):
        text = "Agenda revisión mañana en recepción porfa."
        place = entity(text, "LOCATION", "recepción porfa")
        for frame in (
            creation(),
            creation(place, place),
            creation(place, entity(text, "EVENT_TITLE", "porfa")),
            creation(dict(place, text="sala de juntas porfa")),
            dict(creation(place), status="unavailable"),
            dict(creation(place), intent="OUT_OF_SCOPE"),
            dict(creation(place), intent="UPDATE_EVENT"),
        ):
            with self.subTest(frame=frame):
                self.assertIs(refine_courtesy(text, frame), frame)
