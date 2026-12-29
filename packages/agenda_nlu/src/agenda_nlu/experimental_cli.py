"""Local experimental text preview and ratified-transcript adapter.

No action, proposal, permission, recording, network or persistence is provided.
This is not a calibrated OOD detector and must not be used as an execution gate.
"""
import argparse
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from uuid import uuid4

from .preannotation import suggest
from .scope_policy import REFUSAL, rejects_request
from .request_preparation import prepare_request
from .semantic_catalog import load_catalog
from .temporal_dialogue import TemporalScope
from .transcription_review import (TranscriptReview, begin_transcript_review, edit_transcript,
                                   record_uncertainty_assessment)


@dataclass(frozen=True)
class PreviewStep:
    start: int
    end: int
    status: str
    intents: tuple[str, ...] = ()
    questions: tuple[str, ...] = ()


@dataclass(frozen=True)
class Preview:
    status: str
    intents: tuple[str, ...] = ()
    questions: tuple[str, ...] = ()
    warnings: tuple[str, ...] = ()
    steps: tuple[PreviewStep, ...] = ()


def _infer(path, text):
    from .owner_approval import local_directory
    if path.resolve().parent == (local_directory()/"weak").resolve() and path.name.startswith("curated-"):
        from .auto_pipeline import current_model
        if current_model(path.parent).resolve() == path.resolve():
            from .validation_hybrid import infer_local
            return infer_local(path,text)
    from .weak_training import infer_text
    return infer_text(path, text)


_NOMINAL_AGENDA = re.compile(r'\b((?:mi|tu|su|la|una|esta|esa|aquella|nuestra|vuestra)\s+)(agenda)\b', re.I)


def _preview_rules(text: str) -> dict:
    # Keep entity offsets relative to the original text while masking the noun.
    rule_text = _NOMINAL_AGENDA.sub(lambda match: match[1] + ' ' * len(match[2]), text)
    return suggest(rule_text)


def _preview_one(text: str, model_path: Path, *, infer: Callable = _infer, rules: Callable = _preview_rules) -> Preview:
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
        if 'OUT_OF_SCOPE' in intents or 'out_of_scope' in flags:
            return Preview('unsupported', tuple(intents), (REFUSAL,))
        model = infer(model_path, text)
        if not intents:
            if (isinstance(model, dict) and model.get('status') == 'experimental_candidate'
                    and model.get('intent') == 'OUT_OF_SCOPE'):
                return Preview('unsupported', questions=(REFUSAL,))
            return Preview('clarification_required', questions=('¿Qué deseas hacer con tu agenda?',))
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
        # Accept only literal, unambiguous descriptive spans for questions.
        # References, identities, permissions and confirmation never come from the model.
        if model.get("entity_source") == "crf":
            eligible = {"EVENT_TITLE","REASON","LOCATION","ADDRESS","TIME","DATE","DURATION","MODALITY"}
            for span in model["entities"]:
                label,start,end = span["label"],span["start"],span["end"]
                if label not in eligible:
                    continue
                if (type(start) is not int or type(end) is not int or not 0<=start<end<=len(text)
                        or text[start:end]!=span["text"]):
                    return Preview("invalid")
                if label in fields and fields[label]!=span["text"]:
                    return Preview("clarification_required", tuple(intents), ("¿Puedes precisar ese dato?",))
                fields[label]=span["text"]
        result = prepare_request(intents[0], fields, ambiguous='ambiguous' in flags,
                                 negated='negative' in flags, active_dialogue=False)
        if result.status == 'confirmation_required':
            # No proposal exists, so do not ask for or imply confirmation.
            return Preview('preview_only', tuple(intents), warnings=('Falta validación del servidor y una propuesta individual.',))
        return Preview(result.status, tuple(intents), result.questions,
                       ('Resultado experimental; no se ejecutó ninguna operación.',))
    except (ValueError, TypeError, KeyError, OSError, ImportError, RuntimeError):
        return Preview('unavailable', warnings=('Inferencia local no disponible; revisa el modelo y sus dependencias.',))


# Split only at explicit instruction boundaries. A time or person joined by
# "y" is not a boundary unless a recognized verb follows it.
_VERB = r'(?:agenda(?:r|me)?|agéndame|crea|crear|anota|registra|programa|reserva|cancela|cancelar|elimina|borra|restaura|mueve|reprograma|cambia|modifica|asigna|reasigna|retira|comparte|consulta|busca|muestra|muéstrame|ens[eé][ñn]ame|dime|(?:por\s+favor\s*,?\s*)?(?:qu[eé]\s+(?:tengo|citas\s+tengo|traigo\s+(?:agendado|programado))|(?:mu[eé]strame|ens[eé][ñn]ame)\s+mi\s+agenda)|recuérdame|avísame|aprueba|rechaza|confirma|agrega|añade|completa|marca\s+como\s+(?:realizada|completada)|da\s+por\s+realizada|no\s+(?:cancela|canceles|agendes|crees|asignes))\b'
_BOUNDARY = re.compile(r';\s*(?:(?:y(?:\s+(?:luego|después|también|a\s+continuaci[oó]n))?|luego|después|a\s+continuaci[oó]n)\s*,?\s+)?|,?\s*(?:\by(?:\s+(?:luego|después|también|a\s+continuaci[oó]n))?\s*,?\s+|\b(?:luego|después)(?:\s+de\s+eso)?\s*,?\s+|\ba\s+continuaci[oó]n\s*,?\s+)(?=' + _VERB + ')', re.I)
_QUOTED_SEGMENT = re.compile(r'"[^"\n]*"|“[^”\n]*”|«[^»\n]*»')
_REFERENCE = re.compile(r'\b(?:esa cita|esa reunión|ese evento|la misma|el mismo|cámbiala|cámbialo|cancélala|asígnala|asígnale|recuérdame(?:lo|la))\b', re.I)


def _segments(text: str):
    spans = []
    start = 0
    masked = _QUOTED_SEGMENT.sub(lambda match: '■' * len(match.group()), text)
    for match in _BOUNDARY.finditer(masked):
        left, right = start, match.start()
        while left < right and text[left].isspace():
            left += 1
        while right > left and text[right - 1].isspace():
            right -= 1
        if left == right:
            return None
        spans.append((left, right))
        start = match.end()
    left, right = start, len(text)
    while left < right and text[left].isspace():
        left += 1
    while right > left and text[right - 1].isspace():
        right -= 1
    if left == right:
        return None
    spans.append((left, right))
    return spans


def preview_text(text: str, model_path: Path, *, infer: Callable = _infer, rules: Callable = _preview_rules) -> Preview:
    """Prepare at most five independent previews; never emit an executable batch."""
    if not isinstance(text, str) or not text.strip() or not callable(infer) or not callable(rules):
        return Preview('invalid')
    if rejects_request(text):
        return Preview('unsupported', questions=(REFUSAL,))
    try:
        if rules(text).get('status') == 'split_required':
            return Preview('split_required', questions=('Divide el mensaje en grupos de hasta cinco instrucciones.',))
    except (ValueError, TypeError, AttributeError):
        return Preview('invalid')
    spans = _segments(text)
    if spans is None:
        return Preview('clarification_required', questions=('¿Puedes separar claramente las instrucciones?',))
    if len(spans) > 5:
        return Preview('split_required', questions=('Divide el mensaje en grupos de hasta cinco instrucciones.',))
    if len(spans) == 1:
        return _preview_one(text, model_path, infer=infer, rules=rules)
    steps = []
    for index, (start, end) in enumerate(spans):
        part = text[start:end]
        if index and _REFERENCE.search(part):
            outcome = Preview('clarification_required', questions=('¿A qué cita o propuesta te refieres?',))
        else:
            outcome = _preview_one(part, model_path, infer=infer, rules=rules)
        if outcome.status == 'unsupported':
            return Preview('unsupported', questions=(REFUSAL,))
        steps.append(PreviewStep(start, end, outcome.status, outcome.intents, outcome.questions))
    return Preview('clarification_required' if any(s.status not in ('ready', 'preview_only') for s in steps) else 'preview_only',
                   tuple(intent for step in steps for intent in step.intents),
                   warnings=('Cada paso requiere revisión independiente; no se ha ejecutado ninguna operación.',),
                   steps=tuple(steps))


def preview_ratified_transcript(review: TranscriptReview, scope: TemporalScope, revision: int,
                                model_path: Path, *, ratified: bool, infer: Callable = _infer,
                                rules: Callable = _preview_rules) -> Preview:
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
    parser.add_argument('--model', type=Path, default=None)
    parser.add_argument('--voice-transcript', action='store_true', help='Revisar texto transcrito ya disponible; no captura audio.')
    args = parser.parse_args()
    if args.model is None:
        from .auto_pipeline import current_model
        from .owner_approval import local_directory
        args.model = current_model(local_directory()/'weak')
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
                      'warnings':result.warnings, 'steps':[{'start':s.start, 'end':s.end, 'status':s.status,
                      'intents':s.intents, 'questions':s.questions} for s in result.steps]}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
