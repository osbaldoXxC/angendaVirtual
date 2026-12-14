import unittest

from agenda_nlu.civil_experiment import extend
from agenda_nlu.pilot import digest


class CivilExperimentTest(unittest.TestCase):
    def test_no_reintroduction_or_drift_in_historical_comparison(self):
        base = dict(id="1", source="curated-es-v3/agreement", intent="CREATE_EVENT",
                    split="train", group="a", text="Crea una cita", entities=[])
        valid = dict(base, id="2", group="b", text="Crea un evento",split="validation")
        text = "Dime qué huecos autorizados tengo entre 15:05 y 16:05 el 6 de abril de 2028."
        extra = dict(base, id="3", group="c", source="synthetic_template_v2", text=text,
                     annotation_method="civil-es-v1", reviewed_by_human=False,
                     intent="CHECK_AVAILABILITY",provenance={"text_sha256":digest(text.encode())})
        original = [base,valid]
        self.assertEqual(extend(original,[*original,extra]),[extra])
        for current in ([valid,extra], [base,extra], [*original,extra,extra],
                        [dict(base,intent="CANCEL_EVENT"),valid,extra],
                        [base,dict(valid,text="Cambio"),extra], [*original,dict(extra,text="Otro")],
                        [*original,dict(extra,reviewed_by_human=True)], [*original,dict(extra,split="test")]):
            with self.assertRaises(ValueError):
                extend(original,current)
