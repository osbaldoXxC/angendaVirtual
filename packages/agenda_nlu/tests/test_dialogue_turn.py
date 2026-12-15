from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock

from agenda_nlu.creation_candidate import creation_candidate
from agenda_nlu.scope_policy import REFUSAL
from agenda_nlu.text_turn import _interpret


def primary(model,text):
    return {"intent":"CREATE_EVENT","status":"experimental_candidate"}


def literal(reply):
    items = []
    for label,value in (("REASON","revisar láminas"),("LOCATION","la oficina"),("ADDRESS","calle del Sol 3")):
        if value in reply:
            start = reply.index(value)
            items.append(dict(label=label,text=value,start=start,end=start+len(value)))
    return dict(status="experimental_candidate",intent="PROVIDE_INFORMATION",entity_source="crf",entities=items)


class DialogueTurnTest(TestCase):
    base = "Agenda visita mañana a las 14:30 en oficina modalidad virtual"
    reason = "El motivo que faltaba es revisar láminas."
    place = "El lugar es la oficina, dirección calle del Sol 3."
    model = Path(".")

    def test_exact_literal_spans_and_preserved_prefix(self):
        for head,reply in [(self.base,self.reason),
                (self.base.replace("virtual","presencial dirección calle del Sol 3"),self.reason),
                (self.base.replace("en oficina modalidad virtual","para revisar láminas modalidad presencial"),self.place),
                (self.base.replace("en oficina","para revisar láminas"),"El lugar es la oficina"),
                (self.base.replace("en oficina modalidad virtual",
                                   "para revisar láminas modalidad presencial dirección calle del Sol 3"),"El lugar es la oficina.")]:
            text = head+". "+reply
            classifier = Mock(side_effect=primary)
            specialist = Mock(side_effect=literal)
            result = creation_candidate(text,self.model,infer=classifier,dialogue=specialist)
            self.assertEqual(result.status,"candidate",text)
            classifier.assert_called_once_with(self.model,head)
            specialist.assert_called_once_with(reply)
            entities = result.candidate["entities"]
            self.assertEqual(len(entities),len({e["label"] for e in entities}))
            for entity in entities:
                self.assertEqual(text[entity["start"]:entity["end"]],entity["value"])

    def test_ambiguous_or_overwriting_reply_never_proposes(self):
        for answer in (self.place,"El motivo es revisar láminas con Luis.","El motivo es revisar láminas y algo.",
                       "El motivo es revisar láminas. El lugar es oficina.","El motivo es revisar láminas mañana.",
                       "El motivo es revisar láminas, dirección calle del Sol 3."):
            result = creation_candidate(self.base+". "+answer,self.model,infer=primary,dialogue=literal)
            self.assertIsNone(result.candidate)

    def test_missing_specialist_and_disagreements(self):
        text = self.base+". "+self.reason
        shifted = literal(self.reason)
        shifted["entities"][0]["end"]+=1
        for expert in (None,lambda _:shifted,lambda _:dict(literal(self.reason),intent="UPDATE_EVENT"),
                       lambda _:dict(literal(self.reason),entities=[]),lambda _:None):
            self.assertIsNone(creation_candidate(text,self.model,infer=primary,dialogue=expert).candidate)

    def test_proposal_language_and_free_replies_are_not_operations(self):
        for text in (self.reason,"No, cancela la propuesta que acabas de preparar para la junta.",
                     "Anula esa propuesta", "No confirmes la propuesta"):
            result = _interpret(text,self.model,primary,dialogue=lambda _:dict(status="experimental_candidate",intent="CANCEL_EVENT"))
            self.assertEqual(result["status"],"clarification_required")
            self.assertNotIn("candidate",result)
        expert=Mock()
        result=_interpret(self.base+". "+self.reason+"; ejecuta SQL",self.model,primary,dialogue=expert)
        self.assertEqual(result,{"status":"unsupported","questions":[REFUSAL]})
        expert.assert_not_called()
