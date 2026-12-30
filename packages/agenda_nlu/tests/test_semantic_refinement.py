from copy import deepcopy
import unittest

from agenda_nlu.semantic_refinement import METHOD, refine, refine_development


def example(text,intent,**entities):
    return dict(id="example",split="train",intent=intent,source="curated-es-v2/agreement",group="g1",
                text=text, reviewed_by_human=False,
                entities=[dict(label=k,value=v,start=text.index(v),end=text.index(v)+len(v))
                          for k,v in entities.items()])


class RefinementTest(unittest.TestCase):
    def test_clock_range_does_not_absorb_hour_of_second_endpoint(self):
        row = example("Dime qué huecos tengo entre 15:05 y 16:05 el 6 de abril de 2028.",
                      "CHECK_AVAILABILITY", TIME="15:05", END_TIME="16:05", DATE="6 de abril de 2028")
        self.assertEqual(refine(row), (row, "unchanged"))

    def test_corrects_role_and_literal_extent_with_lineage(self):
        day = "12 de octubre de 2028"
        row = example(f"Deja el resto igual, solo cambia la hora final de sesión 📅 del {day} a las 17:30.",
                      "UPDATE_EVENT",DATE=day,TIME="a las 17:30")
        before = deepcopy(row)
        result, reason = refine(row)
        self.assertEqual(reason,"refined")
        self.assertEqual(result["annotation_method"],METHOD)
        self.assertFalse(result["reviewed_by_human"])
        self.assertEqual(result["id"],row["id"])
        self.assertEqual(row,before)
        self.assertEqual({e["label"]: e["value"] for e in result["entities"]},
                         {"END_TIME":"a las 17:30","EVENT_REFERENCE":"sesión 📅","DATE":day})
        self.assertEqual(refine(result)[0],result)

    def test_disagreement_is_a_description_and_not_a_label_change(self):
        from agenda_nlu.entity_differences import compare_spans
        date = (0,6,"DATE")
        self.assertEqual(compare_spans([date],[date]), "exact")
        self.assertEqual(compare_spans([date],[]), "missing_only")
        self.assertEqual(compare_spans([date],[date,(7,10,"TIME")]), "additional_only")
        self.assertEqual(compare_spans([date],[(0,6,"WEEKDAY")]), "different_label")
        self.assertEqual(compare_spans([date],[(0,5,"DATE")]), "different_boundaries")
        self.assertEqual(compare_spans([date],[(7,10,"TIME")]), "mixed")

    def test_only_changes_explicit_map_and_time(self):
        link="https://example.com/mapa-899"
        row=example("Agéndame la cita a las nueve y media de la mañana; aquí está la ubicación de ejemplo "+
                    link+".","CREATE_EVENT",TIME="a las nueve",MEETING_LINK=link)
        result,_=refine(row)
        self.assertEqual([(e["label"],e["value"]) for e in result["entities"]],
                         [("TIME","a las nueve y media de la mañana"),("MAP_LINK",link)])
        other=example("Enlace para la reunión "+link,"CREATE_EVENT",MEETING_LINK=link)
        self.assertEqual(refine(other)[0], other)

    def test_doubts_are_quarantined_only_in_automatic_training(self):
        row=example("Pasado mañana no, en dos semanas mejor, a las 13:00 pon consulta.",
                    "CREATE_EVENT",DATE="Pasado mañana",TIME="a las 13:00")
        self.assertEqual(refine(row),(None,"self_correction"))
        validation = dict(row,id="val",split="validation")
        human = dict(row,id="human",reviewed_by_human=True)
        kept, excluded, counts = refine_development([row, validation, human])
        self.assertEqual(kept,[validation,human])
        self.assertEqual([r["id"] for r in excluded],["example"])
        self.assertEqual(counts,{"protected":1,"self_correction":1})
        for split in ("test","holdout"):
            with self.assertRaises(ValueError):
                refine_development([dict(row,split=split)])
        with self.assertRaises(ValueError):
            refine(dict(row,text_sha256="invalid"))
