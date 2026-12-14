import unittest
from unittest.mock import Mock

from agenda_nlu.title_cycle import negatives
from agenda_nlu.title_evaluation import supplement


def frame(intent, *entities):
    return dict(status="experimental_candidate", intent=intent, entity_source="crf",
                entities=list(entities))


class TitleCycleTests(unittest.TestCase):
    def test_rejection_families_avoid_guards_and_replay(self):
        additions = negatives([], ["Por favor prende la radio"])
        self.assertTrue(additions)
        self.assertFalse(any(r["text"].startswith("Por favor prende ") for r in additions))
        self.assertTrue(all(r["split"] == "train" and not r["entities"]
                            and r["intent"] == "OUT_OF_SCOPE" for r in additions))
        self.assertFalse(negatives(additions, ["Por favor prende la radio"]))

    def apply(self, first, second, text="texto ficticio"):
        self.expert = Mock(return_value=second)
        path, predict = supplement(("primary", lambda *_: first), ("expert", self.expert))
        return predict(path, text)

    def test_missing_slots_cannot_change_a_literal_or_an_intent(self):
        day = dict(label="DATE", text="mañana")
        title = dict(label="EVENT_TITLE", text="ensayo")
        first = frame("CREATE_EVENT", day)
        second = frame("CREATE_EVENT", title, day)
        self.assertIs(self.apply(first, second), second)
        for other in (frame("RESCHEDULE_EVENT", title, day), frame("CREATE_EVENT", title, title, day),
                      frame("CREATE_EVENT", title, dict(day, text="hoy")),
                      frame("CREATE_EVENT", title, day, dict(label="LOCATION"))):
            self.assertIs(self.apply(first, other), first)
        self.assertIs(self.apply(second, first), second)
        self.expert.assert_not_called()

    def test_exact_clock_never_turns_refusal_into_candidate(self):
        text = "Mejor a las 17:40"
        slot = dict(label="TIME", text="17:40", start=12, end=17)
        first = frame("CHECK_AVAILABILITY", slot)
        answer = frame("PROVIDE_INFORMATION", slot)
        refused = frame("OUT_OF_SCOPE")
        self.assertIs(self.apply(first, answer, text), answer)
        self.assertIs(self.apply(first, refused, text), refused)
        self.assertIs(self.apply(refused, answer, text), refused)
        self.expert.assert_not_called()
        self.assertIs(self.apply(first, answer, "A las 17:40"), first)
        self.assertIs(self.apply(first, answer, "Como a las 17:40"), first)
