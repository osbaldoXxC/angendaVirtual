from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock
from uuid import uuid4

from agenda_nlu.local_speech import LocalSpeechController, PRIVATE_TYPES
from agenda_nlu.temporal_dialogue import TemporalScope
from agenda_nlu.transcription_review import TranscriptReview
from agenda_nlu.voice_preview import Preview, REFUSAL, respond


class VoicePreviewTest(TestCase):
    def setUp(self):
        self.scope = TemporalScope(*(str(uuid4()) for _ in range(4)))
        self.engine = Mock()
        self.engine.set_rate.return_value=True
        self.controller=LocalSpeechController(self.engine,lambda s:s==self.scope)
        self.review=TranscriptReview(self.scope,1,"Envía un correo personal a Clara",())
        self.kwargs=dict(current=lambda s:self.review,speaker=self.controller,
                         preferences={k:False for k in PRIVATE_TYPES})

    def test_no_model_needed_for_refusal_no_private_text_in_speech(self):
        result=respond(self.scope,1,Path("unused"),**self.kwargs)
        self.assertEqual(result.status,"unsupported")
        self.engine.play.assert_called_once_with(REFUSAL)

    def test_unassessed_never_runs_inference(self):
        interpret=Mock()
        self.review=TranscriptReview(self.scope,1,"Clara")
        result=respond(self.scope,1,Path("unused"),interpret=interpret,**self.kwargs)
        self.assertEqual(result.status,"review_required")
        interpret.assert_not_called()
        self.assertNotIn("Clara",self.engine.play.call_args.args[0])

    def test_revision_change_discards_inference_and_audio(self):
        def edited(text,path):
            self.review=TranscriptReview(self.scope,2,"otro texto")
            return Preview("ready")
        result=respond(self.scope,1,Path("unused"),interpret=edited,**self.kwargs)
        self.assertEqual(result.status,"stale")
        self.engine.play.assert_not_called()
        self.assertIsNone(result.interpretation)
