"""Ordered, non-executing preparation of an explicitly segmented command."""
from dataclasses import dataclass
from datetime import datetime
from typing import Mapping

from .instruction_batch import InstructionInput, prepare_instruction_batch
from .request_preparation import RequestPreparation, prepare_request
from .semantic_catalog import load_catalog
from .temporal_dialogue import TemporalScope


@dataclass(frozen=True)
class RequestInput:
    instruction: InstructionInput
    intent: str
    entities: Mapping[str, object]
    ambiguous: bool = False
    negated: bool = False
    active_dialogue: bool = False
    recurring_target: bool = False


@dataclass(frozen=True)
class RequestStep:
    ordinal: int
    start: int
    end: int
    preparation: RequestPreparation


@dataclass(frozen=True)
class RequestBatchPreparation:
    status: str
    steps: tuple[RequestStep, ...] = ()
    questions: tuple[str, ...] = ()


def prepare_request_batch(text: str, scope: TemporalScope, requests: tuple[RequestInput, ...],
                          now: datetime, *, segmentation_unambiguous: bool) -> RequestBatchPreparation:
    """Prepare every independently supplied instruction in order, without action.

    The caller supplies segmentation, classification and dialogue state; none is
    inferred from an earlier step. Scope and context are not authorization.
    A later step never confirms an earlier one automatically. Server-side
    proposal creation and individual confirmation remain separate operations.
    """
    if not isinstance(requests, tuple) or any(not isinstance(item, RequestInput) for item in requests):
        return RequestBatchPreparation('invalid')
    outcome = prepare_instruction_batch(text, scope, tuple(item.instruction for item in requests), now,
                                        segmentation_unambiguous=segmentation_unambiguous)
    if outcome.batch is None:
        questions = {'split_required': ('¿Puedes dividir el mensaje en grupos de hasta cinco instrucciones?',),
                     'clarification_required': ('¿Puedes aclarar o separar las instrucciones?',)}
        return RequestBatchPreparation(outcome.status, questions=questions.get(outcome.status, ()))
    catalog = load_catalog()
    steps = []
    for request, item in zip(requests, outcome.batch.instructions):
        entry = catalog['intents'].get(request.intent) if isinstance(request.intent, str) else None
        kind = entry['kind'] if entry else 'unsupported'
        expected = {'query':'QUERY', 'mutation':'MUTATION', 'approval':'MUTATION', 'dialogue':'DIALOGUE'}.get(kind)
        if expected is not None and item.operation != expected:
            return RequestBatchPreparation('invalid')
        temporal = item.temporal_context.draft.result if item.temporal_context else None
        result = prepare_request(request.intent, request.entities, ambiguous=request.ambiguous,
                                 negated=request.negated, active_dialogue=request.active_dialogue,
                                 recurring_target=request.recurring_target, temporal=temporal)
        if item.temporal_status == 'clarification_required':
            questions = () if result.status == 'confirmation_required' else result.questions
            result = RequestPreparation('clarification_required', questions +
                                        ('¿Puedes aclarar la fecha o la hora de esta instrucción?',))
        steps.append(RequestStep(item.ordinal, item.start, item.end, result))
    return RequestBatchPreparation('prepared', tuple(steps))
