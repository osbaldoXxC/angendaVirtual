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

    def test_revocation_during_failed_rate_change_hides_the_fallback(self):
        engine = Engine()
        allowed = {A}
        controller = LocalSpeechController(engine, lambda scope: scope in allowed)

        def reject_and_revoke(rate):
            allowed.remove(A)
            engine.calls.append(('rate', rate))
            raise RuntimeError('Synthetic rate failure')

        engine.set_rate = reject_and_revoke
        result = controller.start(
            A, (SpeechPart('Nombre ficticio', 'name'),),
            dict(PREF, name=True), source='voice',
        )
        self.assertEqual((result.status, result.text), ('denied', ''))
        self.assertEqual(engine.calls, [('rate', 1.0), ('stop',)])

    def test_revocation_during_start_releases_the_owned_playback(self):
        engine = Engine()
        controller = LocalSpeechController(engine, lambda _: True)
        original_play = engine.play

        def play_and_revoke(text):
            original_play(text)
            controller.revoke(A)

        engine.play = play_and_revoke
        parts = (SpeechPart('Aviso ficticio', 'public'),)
        result = controller.start(A, parts, PREF, source='voice')
        self.assertEqual((result.status, result.text), ('denied', ''))
        self.assertEqual(engine.calls, [('rate', 1.0), ('play', 'Aviso ficticio'), ('stop',)])
        self.assertEqual(controller.control(A, 'resume').status, 'denied')
        self.assertEqual(controller.start(B, parts, PREF, source='voice').status, 'playing')

    def test_revocation_during_resume_stops_the_engine(self):
        engine = Engine()
        allowed = {A}
        controller = LocalSpeechController(engine, lambda scope: scope in allowed)
        parts = (SpeechPart('Aviso ficticio', 'public'),)
        self.assertEqual(controller.start(A, parts, PREF, source='voice').status, 'playing')
        self.assertEqual(controller.control(A, 'pause').status, 'paused')
        original_resume = engine.resume

        def resume_and_revoke():
            original_resume()
            allowed.remove(A)

        engine.resume = resume_and_revoke
        self.assertEqual(controller.control(A, 'resume').status, 'denied')
        self.assertEqual(engine.calls[-2:], [('resume',), ('stop',)])

    def test_failed_stop_keeps_the_engine_busy_until_the_stop_can_be_retried(self):
        engine = Engine()
        controller = LocalSpeechController(engine, lambda _: True)
        parts = (SpeechPart('Aviso ficticio', 'public'),)
        original_stop = engine.stop

        def fail_stop():
            original_stop()
            raise RuntimeError('Synthetic stop failure')

        self.assertEqual(controller.start(A, parts, PREF, source='voice').status, 'playing')
        engine.stop = fail_stop
        self.assertEqual(controller.control(A, 'stop').status, 'unavailable')
        self.assertEqual(controller.control(A, 'pause').status, 'unavailable')
        self.assertEqual(controller.start(B, parts, PREF, source='voice').status, 'busy')
        self.assertEqual(engine.calls, [('rate', 1.0), ('play', 'Aviso ficticio'), ('stop',)])

        engine.stop = original_stop
        self.assertEqual(controller.control(A, 'stop').status, 'stopped')
        self.assertEqual(controller.start(B, parts, PREF, source='voice').status, 'playing')

    def test_revocation_during_start_stays_denied_when_the_engine_cannot_stop(self):
        engine = Engine()
        controller = LocalSpeechController(engine, lambda _: True)
        original_play, original_stop = engine.play, engine.stop
        parts = (SpeechPart('Aviso ficticio', 'public'),)

        def fail_stop():
            raise RuntimeError('Synthetic stop failure')

        def play_and_revoke(text):
            original_play(text)
            controller.revoke(A)

        engine.stop = fail_stop
        engine.play = play_and_revoke
        result = controller.start(A, parts, PREF, source='voice')
        self.assertEqual((result.status, result.text), ('denied', ''))
        self.assertEqual(controller.start(B, parts, PREF, source='voice').status, 'busy')
        engine.play, engine.stop = original_play, original_stop
        controller.revoke(A)
        self.assertEqual(controller.start(B, parts, PREF, source='voice').status, 'playing')


if __name__ == '__main__': unittest.main()
