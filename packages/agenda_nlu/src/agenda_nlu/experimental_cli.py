"""Local experimental text preview and ratified-transcript adapter.

No action, proposal, permission, recording, network or persistence is provided.
This is not a calibrated OOD detector and must not be used as an execution gate.
"""
import argparse
import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from uuid import uuid4

from .preannotation import suggest
from .request_preparation import prepare_request
from .semantic_catalog import load_catalog
from .temporal_dialogue import TemporalScope
from .transcription_review import (TranscriptReview, begin_transcript_review, edit_transcript,
                                   record_uncertainty_assessment)


@dataclass(frozen=True)
class Preview:
    status: str
    intents: tuple[str, ...] = ()
    questions: tuple[str, ...] = ()
    warnings: tuple[str, ...] = ()


def _infer(path, text):
    from .weak_training import infer_text
    return infer_text(path, text)


def preview_text(text: str, model_path: Path, *, infer: Callable = _infer, rules: Callable = suggest) -> Preview:
    """Compare independent candidate signals; never treat confidence as permission."""
    if not isinstance(text, str) or not text.strip() or not callable(infer) or not callable(rules):
        return Preview('invalid')
    try:
        rule = rules(text)
        if not isinstance(rule, dict):
            return Preview('invalid')
        if rule.get('status') == 'split_required':
            return Preview('split_required', questions=('Divide el mensaje en grupos de hasta cinco instrucciones.',))
        intents = rule.get('intents')
        flags = rule.get('flags')
        entities = rule.get('entities')
        catalog = load_catalog()
        if (not isinstance(intents, list) or len(intents) > 5 or not isinstance(flags, list)
                or not isinstance(entities, list) or any(i not in catalog['intents'] for i in intents)):
            return Preview('invalid')
        if not intents:
            return Preview('clarification_required', questions=('¿Qué deseas hacer con tu agenda?',))
        if 'OUT_OF_SCOPE' in intents or 'out_of_scope' in flags:
            return Preview('unsupported', tuple(intents), ('No puedo preparar esa solicitud de agenda.',))
        model = infer(model_path, text)
        if (not isinstance(model, dict) or model.get('status') != 'experimental_candidate'
                or model.get('intent') not in catalog['intents']):
            return Preview('unavailable', warnings=('No se pudo validar la salida del modelo.',))
        if len(intents) != 1 or model['intent'] != intents[0]:
            return Preview('clarification_required', tuple(intents),
                           ('La interpretación no es inequívoca. ¿Puedes separar o precisar tu solicitud?',),
                           ('Las reglas y el modelo no ofrecen una interpretación única comparable.',))
        fields = {}
        for item in entities:
            if not isinstance(item, dict):
                return Preview('invalid')
            start, end, label, value = item.get('start'), item.get('end'), item.get('label'), item.get('value')
            if (type(start) is not int or type(end) is not int or not 0 <= start < end <= len(text)
                    or label not in catalog['entities'] or text[start:end] != value or item.get('action') not in (0, None)):
                return Preview('invalid')
            if item.get('action') is None or label in fields:
                return Preview('clarification_required', tuple(intents), ('¿Puedes precisar a qué dato te refieres?',))
            fields[label] = value
        result = prepare_request(intents[0], fields, ambiguous='ambiguous' in flags,
                                 negated='negative' in flags, active_dialogue=False)
        if result.status == 'confirmation_required':
            # No proposal exists, so do not ask for or imply confirmation.
            return Preview('preview_only', tuple(intents), warnings=('Falta validación del servidor y una propuesta individual.',))
        return Preview(result.status, tuple(intents), result.questions,
                       ('Resultado experimental; no se ejecutó ninguna operación.',))
    except (ValueError, TypeError, KeyError, OSError, ImportError, RuntimeError):
        return Preview('unavailable', warnings=('Inferencia local no disponible; revisa el modelo y sus dependencias.',))


def preview_ratified_transcript(review: TranscriptReview, scope: TemporalScope, revision: int,
                                model_path: Path, *, ratified: bool, infer: Callable = _infer,
                                rules: Callable = suggest) -> Preview:
    """Use only an explicitly ratified, assessed, current transcript revision.

    The caller owns authentication and must bind ratification to this revision.
    A boolean and scope here are guards, not evidence of identity or permission.
    """
    if ratified is not True or not isinstance(review, TranscriptReview):
        return Preview('review_required', questions=('Revisa y ratifica la transcripción antes de continuar.',))
    state = edit_transcript(review, scope, revision, review.text)
    if state.status != 'ready' or review.unresolved != ():
        return Preview('review_required', questions=('Revisa la transcripción y sus incertidumbres antes de continuar.',))
    return preview_text(review.text, model_path, infer=infer, rules=rules)


def main():
    parser = argparse.ArgumentParser(description='Previsualización experimental local; no ejecuta acciones.')
    parser.add_argument('--model', type=Path, default=Path(os.environ.get('LOCALAPPDATA', '.')) / 'AgendaVirtual' / 'ML' / 'weak')
    parser.add_argument('--voice-transcript', action='store_true', help='Revisar texto transcrito ya disponible; no captura audio.')
    args = parser.parse_args()
    text = input('Texto: ')
    if args.voice_transcript:
        scope = TemporalScope(*(str(uuid4()) for _ in range(4)))
        outcome = begin_transcript_review(scope, text)
        if outcome.review is None:
            result = Preview('invalid')
        else:
            print('Transcripción para revisar:', outcome.review.text)
            answer = input('¿Es correcta y no tiene incertidumbres? Escribe SI para ratificar: ')
            if answer != 'SI':
                result = Preview('review_required')
            else:
                assessed = record_uncertainty_assessment(outcome.review, scope, outcome.review.revision, ())
                result = preview_ratified_transcript(assessed.review, scope, outcome.review.revision, args.model, ratified=True)
    else:
        result = preview_text(text, args.model)
    print(json.dumps({'status':result.status, 'intents':result.intents, 'questions':result.questions,
                      'warnings':result.warnings}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
