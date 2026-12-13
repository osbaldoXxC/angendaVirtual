import unittest
from agenda_nlu.local_speech import LocalSpeechController, SpeechPart
from agenda_nlu.temporal_dialogue import TemporalScope

A = TemporalScope(*('00000000-0000-0000-0000-000000000001',) * 4)
B = TemporalScope(*('00000000-0000-0000-0000-000000000002',) * 4)
PREF = dict(name=False, case=False, address=False, time=False, reason=False)


class Engine:
    def __init__(self): self.calls=[]; self.accept=True
    def set_rate(self, rate): self.calls.append(('rate',rate)); return self.accept
    def play(self, text): self.calls.append(('play',text))
    def pause(self): self.calls.append(('pause',))
    def resume(self): self.calls.append(('resume',))
    def stop(self): self.calls.append(('stop',))


class LocalSpeechTest(unittest.TestCase):
    def test_privacy_controls_and_scope(self):
        engine=Engine(); allowed={A,B}; controller=LocalSpeechController(engine,lambda s:s in allowed)
        parts=(SpeechPart('Cita', 'public'), SpeechPart('Ana', 'name'), SpeechPart('1234','secret'))
        self.assertEqual(controller.start(A,parts,PREF,source='text').status,'text_only')
        self.assertFalse(engine.calls)
        self.assertEqual(controller.start(A,parts,PREF,source='voice').status,'playing')
        self.assertEqual(engine.calls[-1],('play','Cita'))
        self.assertEqual(controller.control(B,'stop').status,'denied')
        self.assertEqual(controller.control(A,'pause').status,'paused')
        self.assertEqual(controller.control(A,'resume').status,'playing')
        self.assertEqual(controller.control(A,'rate',rate=1.3).status,'invalid')
        self.assertEqual(controller.control(A,'rate',rate=1.5).status,'playing')
        allowed.remove(A)
        self.assertEqual(controller.control(A,'resume').status,'denied')
        self.assertEqual(engine.calls[-1],('stop',))

    def test_invalid_preferences_engine_failure_and_revocation(self):
        engine=Engine(); controller=LocalSpeechController(engine,lambda _:True)
        parts=(SpeechPart('Respuesta','public'),)
        self.assertEqual(controller.start(A,parts,{},source='voice').status,'invalid')
        engine.accept=False
        self.assertEqual(controller.start(A,parts,PREF,source='voice').text,'Respuesta')
        self.assertFalse(any(x[0]=='play' for x in engine.calls))
        engine.accept=True
        self.assertEqual(controller.start(A,parts,PREF,source='voice').status,'playing')
        self.assertEqual(controller.start(B,parts,PREF,source='voice').status,'busy')
        controller.revoke(A)
        self.assertEqual(controller.start(B,parts,PREF,source='voice').status,'playing')


if __name__ == '__main__': unittest.main()
