"""Candidate semantic inventory and pure clarification rules; never authorization."""
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Sequence


def load_catalog(path: Path | None = None) -> dict:
    """Load and validate the candidate inventory, rejecting duplicate labels."""
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('Duplicate catalog key: ' + key)
            result[key] = value
        return result
    with (path or Path(__file__).with_name('semantic_catalog.json')).open(encoding='utf-8') as source:
        catalog = json.load(source, object_pairs_hook=unique)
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
    if not isinstance(entities, Mapping) or any(k not in catalog['entities'] for k in entities):
        return Assessment('invalid')
    if intent not in catalog['intents'] or catalog['intents'][intent]['kind'] == 'unsupported':
        return Assessment('unsupported')
    if negated:
        return Assessment('clarification_required', clarifications=('negation',))
    if ambiguous:
        return Assessment('clarification_required', clarifications=('ambiguous_reference_or_expression',))
    if catalog['intents'][intent]['kind'] == 'dialogue' and not active_dialogue:
        return Assessment('clarification_required', clarifications=('active_dialogue',))
    present = lambda key: key in entities and entities[key] is not None and entities[key] != '' and entities[key] != []
    required = list(catalog['intents'][intent]['required'])
    if intent == 'CREATE_EVENT':
        if not present('EVENT_TYPE'):
            required.append('EVENT_TYPE')
        elif entities['EVENT_TYPE'] == 'TIMED':
            required.append('TIME')
        elif entities['EVENT_TYPE'] not in ('DATE_ONLY', 'ALL_DAY'):
            return Assessment('clarification_required', clarifications=('EVENT_TYPE',))
        if not present('MODALITY') or entities['MODALITY'] == 'in_person':
            required.append('ADDRESS')
    if intent == 'SET_REMINDER' and entities.get('REMINDER_SCOPE') == 'event':
        required.append('EVENT_REFERENCE')
    if recurring_target and intent in ('UPDATE_EVENT', 'RESCHEDULE_EVENT', 'CANCEL_EVENT', 'DELETE_EVENT', 'ASSIGN_EVENT'):
        required.append('SERIES_SCOPE')
    missing = tuple(k for k in required if not present(k))
    return Assessment('missing_information', missing) if missing else Assessment('ready')


def assess_batch(instructions: Sequence[tuple[str, Mapping[str, object]]]) -> tuple[Assessment, ...]:
    """Reject empty or excessive batches without assessing a partial subset."""
    if not isinstance(instructions, (list, tuple)) or not 1 <= len(instructions) <= 5:
        return (Assessment('invalid_batch'),)
    return tuple(assess_instruction(intent, entities) for intent, entities in instructions)
