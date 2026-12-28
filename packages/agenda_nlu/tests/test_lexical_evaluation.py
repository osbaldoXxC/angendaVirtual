import unittest
from unittest.mock import Mock

from agenda_nlu.lexical_evaluation import specialize


def frame(intent, *labels):
    return dict(status="experimental_candidate", intent=intent, entity_source="crf",
                entities=[dict(label=k) for k in labels])


class SpecialistTest(unittest.TestCase):
    def apply(self, a, b):
        self.expert = Mock(return_value=b)
        path, predict = specialize(("primary", lambda *_: a), ("secondary", self.expert))
        return predict(path, "texto ficticio")

    def test_complete_whole_result_requires_matching_intent_and_no_lost_slots(self):
        a = frame("CREATE_EVENT", "TIME")
        b = frame("CREATE_EVENT", "TIME", "DATE", "EVENT_TITLE")
        self.assertIs(self.apply(a, b), b)
        for other in (frame("CREATE_EVENT", "DATE", "EVENT_TITLE"),
                      frame("CREATE_EVENT", "TIME", "DATE", "DATE", "EVENT_TITLE"),
                      frame("UPDATE_EVENT", "EVENT_REFERENCE", "LOCATION"),
                      dict(b, status="unavailable"), dict(b, entity_source="invalid")):
            self.assertIs(self.apply(a, other), a)

    def test_never_overrides_refusal_or_introduces_operation(self):
        refusal = frame("OUT_OF_SCOPE")
        a = frame("UPDATE_EVENT", "LOCATION")
        self.assertIs(self.apply(a, refusal), refusal)
        for original in (refusal, frame("QUERY_EVENTS"), frame("CONFIRM_ACTION"),
                         dict(a, status="unavailable")):
            self.assertIs(self.apply(original, a), original)
            self.expert.assert_not_called()

    def test_context_rejects_mixed_or_duplicate_answers(self):
        a = frame("PROVIDE_INFORMATION")
        b = frame("PROVIDE_INFORMATION", "TIME")
        self.assertIs(self.apply(a, b), b)
        self.assertIs(self.apply(a, frame("PROVIDE_INFORMATION", "TIME", "DATE")), a)
        self.assertIs(self.apply(a, frame("PROVIDE_INFORMATION", "TIME", "TIME")), a)
