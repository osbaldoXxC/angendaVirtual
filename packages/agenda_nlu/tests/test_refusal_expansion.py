from dataclasses import replace
import unittest

from agenda_nlu.refusal_expansion import isolated_additions
from agenda_nlu.weak_training import Record


class RefusalExpansionTest(unittest.TestCase):
    def setUp(self):
        self.example = Record("a","Envía el correo sobre el cobro","train","one","OUT_OF_SCOPE",(),"synthetic")
        self.other = replace(self.example,id="b",text="Manda un email privado")
        self.eligible = replace(self.example,id="c",group="two",text="Compra un libro")

    def test_discard_whole_family_for_lexical_or_group_overlap(self):
        control = replace(self.example,id="v",split="validation",group="held")
        for query in (replace(control,text="¡ENVÍA el correo al proveedor!"),
                      replace(control,text="Manda un email privado ahora"),
                      replace(control,text="Otro texto",group="one")):
            self.assertEqual(isolated_additions([self.example,self.other,self.eligible],[query]),[self.eligible])

    def test_no_other_supervision_or_splits(self):
        for change in (dict(intent="CREATE_EVENT"),dict(spans=("forged",)),dict(split="validation")):
            with self.assertRaises(ValueError):
                isolated_additions([replace(self.example,**change)],[])
