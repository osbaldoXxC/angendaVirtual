import json
from pathlib import Path
import tempfile
from unittest import TestCase

from agenda_nlu.curation import checked, curate
from agenda_nlu.weak_training import load_records


class CurationTest(TestCase):
    def setUp(self):
        self.weak = dict(eligible_single=True, intents=["CREATE_EVENT"], flags=[], issues=[], entities=[],
                         votes=dict(rules=["CREATE_EVENT"],template="CREATE_EVENT"))

    def test_uncertainty_and_contradiction_excluded(self):
        for override in (dict(flags=["ambiguous"]),dict(flags=["correction"]),dict(flags=["negative"]),
                         dict(issues=["template_only"]),dict(eligible_single=False),
                         dict(votes=dict(rules=["QUERY_EVENTS"],template="CREATE_EVENT"))):
            self.assertIsNone(curate("Agenda la reunión",dict(self.weak,**override))[0])

    def test_rejection_removes_operation_and_slots(self):
        for text in ("Envía un correo personal","Realizar compras","Ejecutar SQL",
                     "Agenda mi cita y compra flores"):
            intent,entities,reason = curate(text,dict(self.weak,entities=[{"action":0}]))
            self.assertEqual((intent,entities,reason),("OUT_OF_SCOPE",[],"scope_rejection"))
            with self.assertRaises(ValueError):
                checked(dict(text=text,split="train",intent="CREATE_EVENT",entities=[]))

    def test_unicode_range_and_ambiguous_time(self):
        text = "📆 reunión de 10:00 a 11:00"
        entities = [dict(label="TIME",start=text.index(t),end=text.index(t)+5,value=t,action=0)
                    for t in ("10:00","11:00")]
        row = dict(self.weak,entities=entities)
        intent,slots,reason = curate(text,row)
        self.assertEqual(reason,"time_range")
        self.assertEqual(slots[1]["label"],"END_TIME")
        checked(dict(text=text,split="train",intent=intent,entities=slots))
        self.assertEqual(entities[1]["label"],"TIME")
        self.assertIsNone(curate(text.replace(" a "," o "),row)[0])

    def test_development_loader_refuses_test_and_holdout(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp)/"fixture.jsonl"
            for split in ("test","holdout"):
                file.write_text("".join(json.dumps(dict(id=s,group=s,text=s,split=s,intent="CREATE_EVENT",
                                entities=[],source="fixture"))+"\n" for s in ("train","validation",split)), "utf8")
                with self.assertRaises(ValueError):
                    load_records(file,development_only=True)
