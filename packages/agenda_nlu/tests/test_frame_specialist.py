import unittest

from agenda_nlu.frame_specialist import combine


class SpecialistTest(unittest.TestCase):
    def test_no_rerouting_external_or_query(self):
        def unexpected(*args):
            self.fail("Unexpected invocation of creation model")
        for intent in ("OUT_OF_SCOPE", "QUERY_EVENTS", "PROVIDE_INFORMATION"):
            general = dict(intent=intent, entities=[])
            directory, predict = combine(("general", lambda *_: general), ("civil", unexpected))
            self.assertIs(predict(directory, "consulta"), general)

    def test_creation_disagreement_or_invalid_bio_abstains(self):
        primary = dict(intent="CREATE_EVENT", entity_source="crf", entities=[{"label": "DATE"}])
        for other in (dict(intent="QUERY_EVENTS"), dict(intent="CREATE_EVENT")):
            key, predict = combine((1, lambda *_: primary), (2, lambda *_: other))
            self.assertEqual(predict(key, "crea"), dict(status="unavailable", intent="CREATE_EVENT", entities=[]))

    def test_creation_uses_whole_specialist_or_refusal(self):
        primary = dict(intent="CREATE_EVENT", entities=[{"label": "DATE"}])
        for other in (dict(intent="CREATE_EVENT", entity_source="crf", entities=[{"label": "EVENT_TITLE"}]),
                      dict(intent="OUT_OF_SCOPE", entities=[])):
            key, predict = combine((1, lambda *_: primary), (2, lambda *_: other))
            self.assertIs(predict(key, "crea"), other)
