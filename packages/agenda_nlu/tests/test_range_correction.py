import unittest

from agenda_nlu.range_correction import eligible_range


class DateRangeTest(unittest.TestCase):
    def test_only_exact_train_duplicates_in_order(self):
        for start,end,valid in (("29 de febrero de 2028","1 de marzo de 2028",True),
                                ("29 de febrero de 2027","1 de marzo de 2027",False),
                                ("6 de enero de 2029","6 de enero de 2028",False)):
            text = f"Busca citas relacionadas con Sofía entre el {start} y el {end}."
            slots = [dict(start=text.index(v),end=text.index(v)+len(v),value=v,label=k,action=0)
                     for k,v in (("RELATED_PERSON","Sofía"),("DATE",start),("DATE",end))]
            vote = dict(split="train",reviewed_by_human=False,intents=["QUERY_EVENTS"],flags=[],
                        votes=dict(rules=["QUERY_EVENTS"],template="QUERY_EVENTS"),entities=slots,
                        provenance=dict(template_family="consulta_busqueda:02"))
            self.assertEqual(eligible_range(text,vote),valid)
            for changed in (dict(split="validation"),dict(split="holdout"),dict(flags=["ambiguous"]),
                            dict(reviewed_by_human=True),dict(entities=slots[:2]),
                            dict(entities=[*slots[:2],dict(slots[2],start=0)])):
                self.assertFalse(eligible_range(text,dict(vote,**changed)))
            self.assertFalse(eligible_range(text+" Y cancela otra cita.",vote))
