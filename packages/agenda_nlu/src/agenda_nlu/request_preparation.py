"""Prepare human-readable questions, without authorizing or executing requests."""
from dataclasses import dataclass
from datetime import date
from typing import Mapping

from .semantic_catalog import assess_instruction, load_catalog
from .temporal_preparation import TemporalPreparation


@dataclass(frozen=True)
class RequestPreparation:
    status: str
    questions: tuple[str, ...] = ()


_QUESTIONS = {
    'EVENT_TITLE': '¿Cuál es el título de la cita?',
    'DATE': '¿Qué fecha o rango corresponde?',
    'END_DATE': '¿Hasta qué fecha abarca la cita de día completo?',
    'REASON': '¿Cuál es el motivo?',
    'LOCATION': '¿Cuál es el lugar?',
    'EVENT_TYPE': '¿La cita tiene hora, es sin hora o dura todo el día?',
    'TIME': '¿A qué hora comienza?',
    'ADDRESS': '¿Cuál es la dirección de la cita presencial?',
    'EVENT_REFERENCE': '¿A qué cita te refieres?',
    'REQUEST_REFERENCE': '¿A qué solicitud de cambio te refieres?',
    'CHANGE': '¿Qué cambio deseas hacer?',
    'ASSIGNEE': '¿A qué responsable te refieres?',
    'REMINDER_SCOPE': '¿El recordatorio es general o para una cita?',
    'REMINDER_OFFSET': '¿Con cuánta anticipación quieres el recordatorio?',
    'SERIES_SCOPE': '¿El cambio afecta solo esta ocurrencia, esta y las futuras, o toda la serie?',
    'VISIBILITY': '¿Qué visibilidad deseas?',
    'COMMENT': '¿Qué comentario deseas agregar o modificar?',
    'COMMENT_REFERENCE': '¿A qué comentario te refieres?',
    'dialogue_information': '¿Qué información deseas proporcionar?',
}
_CLARIFICATIONS = {
    'negation': '¿Puedes aclarar si deseas realizar o descartar la acción?',
    'ambiguous_reference_or_expression': '¿Puedes precisar a qué te refieres?',
    'active_dialogue': 'No hay un diálogo activo para esta respuesta. ¿Qué deseas hacer?',
    'EVENT_TYPE': '¿La cita tiene hora, es sin hora o dura todo el día?',
    'MODALITY': '¿Cuál es la modalidad de la cita?',
}


def prepare_request(intent: str, entities: Mapping[str, object], *, ambiguous: bool = False,
                    negated: bool = False, active_dialogue: bool = False,
                    recurring_target: bool = False,
                    temporal: TemporalPreparation | None = None) -> RequestPreparation:
    """Prepare a question or next step; input flags are not proof of authority.

    For ALL_DAY creation, the caller supplies a separately resolved temporal
    result with a validated exclusive civil end. Extracted END_DATE is a mention,
    never itself an exclusive endpoint. No actor, owner or role is accepted.
    """
    assessment = assess_instruction(intent, entities, ambiguous=ambiguous, negated=negated,
                                    active_dialogue=active_dialogue, recurring_target=recurring_target)
    if assessment.status == 'missing_information':
        return RequestPreparation(assessment.status, tuple(_QUESTIONS.get(field, '¿Puedes proporcionar el dato faltante?')
                                                            for field in assessment.missing))
    if assessment.status == 'clarification_required':
        return RequestPreparation(assessment.status, tuple(_CLARIFICATIONS.get(field, '¿Puedes aclarar tu solicitud?')
                                                            for field in assessment.clarifications))
    if assessment.status != 'ready':
        return RequestPreparation(assessment.status)
    if intent == 'CREATE_EVENT' and entities.get('EVENT_TYPE') == 'ALL_DAY':
        if (not isinstance(temporal, TemporalPreparation) or temporal.status != 'ready'
                or temporal.kind != 'ALL_DAY' or type(temporal.civil_start) is not date
                or type(temporal.civil_end) is not date
                or temporal.civil_end <= temporal.civil_start):
            return RequestPreparation('temporal_resolution_required',
                                      ('¿Puedes aclarar las fechas de inicio y fin de la cita?',))
    kind = load_catalog()['intents'][intent]['kind']
    if kind in ('mutation', 'approval'):
        return RequestPreparation('confirmation_required', ('¿Confirmas esta propuesta?',))
    return RequestPreparation('ready')
