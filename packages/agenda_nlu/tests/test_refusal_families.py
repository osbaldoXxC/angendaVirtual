from dataclasses import replace
import unittest

from agenda_nlu.refusal_families import audit
from agenda_nlu.weak_training import Record


class FamilyRefusalsTest(unittest.TestCase):
    def test_guard_is_separate_from_raw_held_out_predictions(self):
        refusal = Record("a","Compra flores","train","one","OUT_OF_SCOPE",(),"synthetic")
        meeting = Record("b","Consulta mi agenda de hoy","train","two","QUERY_EVENTS",(),"synthetic")
        guesses = {"a":"CREATE_EVENT","b":"OUT_OF_SCOPE"}
        result = audit([refusal,meeting],guesses)
        self.assertEqual(result["classifier"]["false_acceptance_oos"]["rate"],1)
        self.assertEqual(result["classifier_with_scope_rule"]["false_acceptance_oos"]["rate"],0)
        self.assertEqual(result["classifier_with_scope_rule"]["false_rejection"]["rate"],1)
        for rows in ([replace(refusal,split="validation"),meeting],[refusal,refusal],[meeting],
                     [replace(refusal,spans=("invalid",)),meeting]):
            with self.assertRaises(ValueError):
                audit(rows,guesses)
