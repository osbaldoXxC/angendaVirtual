from copy import deepcopy
import unittest

from agenda_nlu.span_agreement import combine


class AgreementTest(unittest.TestCase):
    def setUp(self):
        self.text = "📆 Visita mañana"
        self.title = dict(label="EVENT_TITLE",start=2,end=8,text="Visita")
        self.day = dict(label="DATE",start=9,end=15,text="mañana")
        self.empty = dict(status="experimental_candidate",intent="CREATE_EVENT",entities=[],entity_source="crf")

    def test_only_complete_literal_agreement(self):
        base = dict(self.empty,entities=[self.title,self.day])
        secondary = dict(self.empty,entities=[self.day])
        for policy in ("majority","unanimous","base_supported"):
            self.assertEqual(combine(self.text,[base,secondary,secondary],policy),secondary)
        self.assertEqual(combine(self.text,[self.empty,secondary,secondary],"majority"),secondary)
        self.assertNotIn("entity_source",combine(self.text,[self.empty,secondary,secondary],"base_supported"))
        self.assertEqual(combine(self.text,[self.empty]*3,"unanimous"),self.empty)
        self.assertEqual(base["entities"],[self.title,self.day])

    def test_abstention_is_not_a_successful_empty_extraction(self):
        abstain = deepcopy(self.empty)
        del abstain["entity_source"]
        self.assertEqual(combine(self.text,[abstain]*3,"majority"),abstain)
        self.assertEqual(combine(self.text,[self.empty,self.empty,abstain],"unanimous"),abstain)
        refusal = dict(abstain,intent="OUT_OF_SCOPE")
        self.assertEqual(combine(self.text,[refusal]*3,"majority"),refusal)
        with self.assertRaises(ValueError):
            combine(self.text,[dict(refusal,entities=[self.day])]*3,"majority")

    def test_no_overlapping_votes_drift_or_invented_roles(self):
        for spans in ([self.day,self.day],[dict(self.title,start=1)],
                      [dict(self.day,label="PERMISSION")],[dict(self.day,text="otro")]):
            with self.assertRaises(ValueError):
                combine(self.text,[dict(self.empty,entities=spans)]*3,"majority")
        with self.assertRaises(ValueError):
            combine(self.text,[self.empty,self.empty,dict(self.empty,intent="DELETE_EVENT")],"majority")
