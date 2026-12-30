"""Ephemeral voice preview. An authenticated host owns the current STT revision."""
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .experimental_cli import Preview, preview_text
from .local_speech import LocalSpeechController, SpeechOutcome, SpeechPart
from .scope_policy import REFUSAL
from .temporal_dialogue import TemporalScope
from .transcription_review import TranscriptReview, edit_transcript

# No free text from transcripts, entities, model output or backend reaches the speaker.
PUBLIC = {
    "unsupported": REFUSAL,
    "clarification_required": "Necesito una aclaración. Revisa la pregunta en pantalla.",
    "missing_information": "Faltan datos de la cita. Revisa la pregunta en pantalla.",
    "split_required": "Divide el mensaje en grupos de hasta cinco instrucciones.",
    "review_required": "Revisa la transcripción antes de continuar.",
    "ready": "Revisa la interpretación en pantalla.",
    "preview_only": "Revisa cada operación en pantalla. No se ejecutó ninguna acción.",
}


@dataclass(frozen=True)
class VoicePreview:
    status: str
    interpretation: Preview | None = None
    playback: SpeechOutcome | None = None


def respond(scope: TemporalScope, revision: int, model: Path, *,
            current: Callable[[TemporalScope], TranscriptReview | None],
            speaker: LocalSpeechController, preferences: dict[str,bool], rate=1.0,
            interpret: Callable = preview_text) -> VoicePreview:
    """Resolve the current authenticated turn before and after inference.

    Only a trusted server-side assessment can mark a transcript clear. Editing
    or changing the session invalidates it. This API accepts no approval flag.
    """
    def latest():
        try:
            value = current(scope)
            return value if isinstance(value,TranscriptReview) and value.scope==scope else None
        except Exception:
            return None

    def stale():
        speaker.revoke(scope)
        return VoicePreview("stale")

    review = latest()
    if review is None:
        return stale()
    check = edit_transcript(review,scope,revision,review.text)
    if check.status not in ("ready","review_required"):
        return stale()
    result = (interpret(review.text,model) if check.status=="ready" else Preview("review_required"))
    if latest()!=review:
        return stale()
    if not isinstance(result,Preview) or result.status not in PUBLIC:
        return VoicePreview("unavailable")
    playback = speaker.start(scope,(SpeechPart(PUBLIC[result.status],"public"),),preferences,
                             source="voice",rate=rate)
    if latest()!=review or playback.status=="denied":
        return stale()
    return VoicePreview(result.status,result,playback)
