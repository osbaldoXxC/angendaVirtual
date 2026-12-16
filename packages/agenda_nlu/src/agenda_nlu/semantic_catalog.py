"""Versioned semantic inventory and pure clarification rules."""
import json
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from typing import Mapping, Sequence


# T-019 records product approval for this exact inventory (28 intents, 38 entities).
_APPROVED_CATALOG_SHA256 = '28129f29ae6016e9f7dd9130d628b9a4af2eadf127a6dfc5b8dec04334809635'


def load_catalog(path: Path | None = None, *, require_product_approval: bool = False) -> dict:
    """Validate the inventory and optionally require the approved 0.2.0-candidate file.

    Approval covers the labels and their definitions. Operation permissions,
    confirmation, and ambiguity review remain the responsibility of the caller.
    """
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('Duplicate catalog key: ' + key)
            result[key] = value
        return result
    source = (path or Path(__file__).with_name('semantic_catalog.json')).read_bytes()
    if require_product_approval and sha256(source).hexdigest() != _APPROVED_CATALOG_SHA256:
        raise ValueError('Semantic catalog file has no recorded product approval')
    catalog = json.loads(source.decode('utf-8'), object_pairs_hook=unique)
    if not isinstance(catalog, dict) or catalog.get('status') != 'candidate' or not catalog.get('version'):
        raise ValueError('Invalid catalog metadata')
    intents, entities = catalog.get('intents'), catalog.get('entities')
    if not isinstance(intents, dict) or not intents or not isinstance(entities, dict) or not entities:
        raise ValueError('Missing catalog labels')
    for label, entry in entities.items():
        if not label or not isinstance(entry, dict) or not isinstance(entry.get('description'), str) or not entry['description']:
            raise ValueError('Invalid entity')
    for label, entry in intents.items():
        if (not label or not isinstance(entry, dict) or entry.get('kind') not in
                ('mutation', 'approval', 'query', 'dialogue', 'unsupported') or
                not isinstance(entry.get('description'), str) or not entry['description'].strip() or
                not isinstance(entry.get('required'), list) or
                any(not isinstance(e, str) or e not in entities for e in entry['required']) or
                len(set(entry['required'])) != len(entry['required'])):
            raise ValueError('Invalid intent')
    return catalog


@dataclass(frozen=True)
class Assessment:
    status: str
    missing: tuple[str, ...] = ()
    clarifications: tuple[str, ...] = ()


def assess_instruction(intent: str, entities: Mapping[str, object], *,
                       ambiguous: bool = False, negated: bool = False,
                       active_dialogue: bool = False, recurring_target: bool = False) -> Assessment:
    """Assess explicitly supplied fields. Ready means semantically complete only.

    Values are extracted mentions, not resolved IDs or validated temporal values.
    The caller must supply ambiguity and context flags; this is not a parser.
    """
    catalog = load_catalog()
    if (not isinstance(intent, str) or not isinstance(entities, Mapping)
            or any(type(flag) is not bool for flag in (ambiguous, negated, active_dialogue, recurring_target))
            or any(k not in catalog['entities'] for k in entities)):
        return Assessment('invalid')
    if intent not in catalog['intents'] or catalog['intents'][intent]['kind'] == 'unsupported':
        return Assessment('unsupported')
    if negated:
        return Assessment('clarification_required', clarifications=('negation',))
    if ambiguous:
        return Assessment('clarification_required', clarifications=('ambiguous_reference_or_expression',))
    if catalog['intents'][intent]['kind'] == 'dialogue' and not active_dialogue:
        return Assessment('clarification_required', clarifications=('active_dialogue',))
    def present(key):
        value = entities.get(key)
        if isinstance(value, str):
            return bool(value.strip())
        if isinstance(value, (list, tuple)):
            return bool(value) and all(isinstance(item, str) and bool(item.strip()) for item in value)
        return False
    required = list(catalog['intents'][intent]['required'])
    if intent == 'CREATE_EVENT':
        if not present('EVENT_TYPE'):
            required.append('EVENT_TYPE')
        elif entities['EVENT_TYPE'] == 'TIMED':
            required.append('TIME')
        elif entities['EVENT_TYPE'] == 'ALL_DAY':
            required.append('END_DATE')
        elif entities['EVENT_TYPE'] not in ('DATE_ONLY', 'ALL_DAY'):
            return Assessment('clarification_required', clarifications=('EVENT_TYPE',))
        if not present('MODALITY') or entities['MODALITY'] == 'IN_PERSON':
            required.append('ADDRESS')
        elif entities['MODALITY'] not in ('VIRTUAL', 'PHONE', 'CUSTOM'):
            return Assessment('clarification_required', clarifications=('MODALITY',))
    if intent == 'PROVIDE_INFORMATION' and not any(present(k) for k in entities):
        return Assessment('missing_information', ('dialogue_information',))
    if intent == 'SET_REMINDER' and entities.get('REMINDER_SCOPE') == 'EVENT':
        required.append('EVENT_REFERENCE')
    if recurring_target and intent in ('UPDATE_EVENT', 'RESCHEDULE_EVENT', 'CANCEL_EVENT', 'DELETE_EVENT', 'ASSIGN_EVENT', 'REASSIGN_EVENT', 'REMOVE_ASSIGNEE'):
        required.append('SERIES_SCOPE')
    missing = tuple(k for k in required if not present(k))
    return Assessment('missing_information', missing) if missing else Assessment('ready')


def assess_batch(instructions: Sequence[tuple[str, Mapping[str, object]]]) -> tuple[Assessment, ...]:
    """Reject empty or excessive batches without assessing a partial subset."""
    if not isinstance(instructions, (list, tuple)) or not 1 <= len(instructions) <= 5:
        return (Assessment('invalid_batch'),)
    return tuple(assess_instruction(intent, entities) for intent, entities in instructions)
