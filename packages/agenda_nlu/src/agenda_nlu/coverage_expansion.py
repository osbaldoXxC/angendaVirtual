"""Train-only synthetic coverage expansion; generated labels are not human review."""
import hashlib
import json
import os
from collections import Counter
from pathlib import Path
from unicodedata import normalize

from .semantic_catalog import load_catalog

INTENTS = {
'CREATE_EVENT':'crea una cita para revisar el equipo', 'UPDATE_EVENT':'cambia el motivo de mi cita',
'RESCHEDULE_EVENT':'reprograma mi consulta', 'CANCEL_EVENT':'cancela mi cita pendiente',
'DELETE_EVENT':'elimina mi cita de la agenda', 'ASSIGN_EVENT':'asigna a Julia como responsable',
'ACKNOWLEDGE_EVENT':'acuso recibo de mi asignación', 'COMPLETE_EVENT':'marco realizada mi responsabilidad',
'QUERY_EVENTS':'consulta mis citas', 'CHECK_AVAILABILITY':'consulta si estoy disponible',
'SET_REMINDER':'configura un recordatorio de mi cita', 'APPROVE_CHANGE_REQUEST':'aprueba la solicitud de cambio',
'PROVIDE_INFORMATION':'la fecha es el martes', 'CONFIRM_ACTION':'confirmo esta propuesta',
'REJECT_ACTION':'rechazo esta propuesta', 'OUT_OF_SCOPE':'escribe un poema sobre la luna',
'ADD_COMMENT':'agrega un comentario a mi cita', 'EDIT_OWN_COMMENT':'edita mi comentario de la cita',
'RESTORE_EVENT':'restaura la cita eliminada', 'REASSIGN_EVENT':'reasigna la cita a Julia',
'REMOVE_ASSIGNEE':'retira a Julia de la asignación', 'SET_VISIBILITY':'haz privada mi cita',
'SHARE_EVENT':'comparte mi cita', 'REJECT_CHANGE_REQUEST':'rechaza la solicitud de cambio',
'WITHDRAW_CHANGE_REQUEST':'retira mi solicitud de cambio', 'UPDATE_CHANGE_REQUEST':'modifica mi solicitud de cambio',
'QUERY_CHANGE_REQUESTS':'consulta mis solicitudes de cambio', 'DELETE_OWN_COMMENT':'borra mi comentario de la cita',
}
# Each value is a literal mention in a full, semantically coherent utterance.
ENTITIES = {
'EVENT_TITLE':('CREATE_EVENT','crea una cita titulada {v}','revisión de equipo'),
'EVENT_TYPE':('CREATE_EVENT','crea una cita {v}','sin hora'),
'DATE':('CREATE_EVENT','crea una cita para {v}','el 14 de octubre de 2029'),
'WEEKDAY':('CREATE_EVENT','crea una cita el {v}','martes'),
'TIME':('CREATE_EVENT','crea una cita {v}','a las diez de la mañana'),
'END_TIME':('CREATE_EVENT','crea una cita que termine {v}','a las cinco de la tarde'),
'DURATION':('CREATE_EVENT','crea una cita de {v}','cuarenta minutos'),
'LOCATION':('CREATE_EVENT','crea una cita en {v}','la biblioteca'),
'ADDRESS':('CREATE_EVENT','crea una cita presencial en {v}','calle Olivo 41'),
'REASON':('CREATE_EVENT','crea una cita para {v}','revisar los materiales'),
'RELATED_PERSON':('CREATE_EVENT','crea una cita sobre {v}','la señora Amelia'),
'ASSIGNEE':('ASSIGN_EVENT','asigna la cita a {v}','Lucía'),
'CALENDAR_OWNER':('QUERY_EVENTS','consulta la agenda de {v}','mi jefe'),
'EVENT_REFERENCE':('CANCEL_EVENT','cancela {v}','la reunión de entrega'),
'CASE_REFERENCE':('QUERY_EVENTS','busca citas del expediente {v}','FICTICIO-874'),
'PRIORITY':('CREATE_EVENT','crea una cita de prioridad {v}','alta'),
'REMINDER_OFFSET':('SET_REMINDER','avísame {v} de la cita','veinte minutos antes'),
'RECURRENCE':('CREATE_EVENT','crea una cita {v}','cada dos semanas'),
'STATUS':('QUERY_EVENTS','busca mis citas {v}','pendientes'),
'CHANGE':('UPDATE_EVENT','cambia mi cita: {v}','el título será revisión final'),
'REMINDER_SCOPE':('SET_REMINDER','configura un recordatorio {v}','para esta cita'),
'REQUEST_REFERENCE':('APPROVE_CHANGE_REQUEST','aprueba {v}','la solicitud de cambio de la visita'),
'COMMENT':('ADD_COMMENT','agrega este comentario: {v}','faltan las firmas'),
'CATEGORY':('CREATE_EVENT','crea una cita en la categoría {v}','Capacitación'),
'MODALITY':('CREATE_EVENT','crea una cita {v}','telefónica'),
'SERIES_SCOPE':('UPDATE_EVENT','cambia {v} de la serie','esta y las futuras'),
'RECURRENCE_END':('CREATE_EVENT','repite la cita semanalmente {v}','hasta el 12 de julio de 2029'),
'MEETING_LINK':('CREATE_EVENT','crea una reunión con enlace {v}','https://example.com/sala'),
'PHONE':('CREATE_EVENT','crea una cita telefónica al número {v}','555 010 2040'),
'REMINDER_TIME':('SET_REMINDER','avísame de la cita sin hora {v}','a las siete de la mañana'),
'END_DATE':('CREATE_EVENT','crea un evento que termine {v}','el 21 de marzo de 2029'),
'TIME_ZONE':('CREATE_EVENT','crea una cita a las diez en {v}','hora de Ciudad de México'),
'VISIBILITY':('SET_VISIBILITY','cambia la cita a {v}','privada'),
'AVAILABILITY':('CREATE_EVENT','crea un evento de día completo y márcame {v}','ocupado'),
'MAP_LINK':('CREATE_EVENT','crea una cita con mapa {v}','https://example.com/mapa'),
'REMINDER_RECIPIENT':('SET_REMINDER','envía el recordatorio a {v}','la responsable Julia'),
'COMMENT_REFERENCE':('EDIT_OWN_COMMENT','edita {v}','mi comentario sobre la entrega'),
'REQUEST_CHANGE':('UPDATE_CHANGE_REQUEST','cambia mi solicitud: {v}','mover la visita al jueves'),
}
_PREFIXES = ('Por favor, ', 'Oye, ', 'Para esta solicitud: ')


def _hash(data):
    return hashlib.sha256(data).hexdigest()


def _key(text):
    return normalize('NFC', ' '.join(text.split())).casefold()


def expand(coverage_path: Path, training_path: Path, partitions_path: Path, candidates_path: Path,
           output_path: Path, report_path: Path, *, scarcity: int = 30):
    """Use train frequencies only; other splits supply collision guards, never examples."""
    catalog = load_catalog()
    if set(INTENTS) != set(catalog['intents']) or set(ENTITIES) != set(catalog['entities']):
        raise ValueError('Templates must match the candidate catalog exactly')
    coverage = json.loads(coverage_path.read_text(encoding='utf-8-sig'))
    raw = training_path.read_bytes()
    if _hash(raw) != coverage['training_sha256']:
        raise ValueError('Training file differs from coverage evidence')
    training = [row for line in raw.decode('utf-8-sig').splitlines()
                if (row := json.loads(line)).get('split') == 'train']
    if not training:
        raise ValueError('No train examples available')
    intent_counts = Counter(row['intent'] for row in training)
    entity_counts = Counter(e['label'] for row in training for e in row['entities'])
    if dict(intent_counts) != coverage['train_intents'] or dict(entity_counts) != coverage['train_entities']:
        raise ValueError('Train frequencies differ from coverage evidence')
    assignments = json.loads(partitions_path.read_text(encoding='utf-8-sig'))
    candidates = [json.loads(line) for line in candidates_path.read_text(encoding='utf-8-sig').splitlines()]
    if len(candidates) != 5000 or len(assignments) != 5000:
        raise ValueError('Expected complete 5000-row duplicate guard')
    for row in candidates:
        if row['id'] not in assignments or _hash(row['text'].encode()) != assignments[row['id']]['text_sha256']:
            raise ValueError('Candidate source does not match assignments')
    occupied = {_key(row['text']) for row in candidates}
    existing_ids = set(assignments)
    groups = {v['group'] for v in assignments.values()}
    rows = []
    def add(family, intent, body, label=None, value=None):
        group = 'SYNTH-COVERAGE-' + family
        if group in groups:
            raise ValueError('Synthetic family collides with an existing group')
        for index, prefix in enumerate(_PREFIXES):
            text = prefix + body
            if _key(text) in occupied:
                raise ValueError('Duplicate candidate text')
            occupied.add(_key(text))
            identifier = group + '-' + str(index + 1)
            if identifier in existing_ids:
                raise ValueError('Duplicate candidate ID')
            existing_ids.add(identifier)
            entities = []
            if label:
                if body.count(value) != 1:
                    raise ValueError('Entity mention must be unique')
                start = len(prefix) + body.index(value)
                entities.append({'start': start, 'end': start + len(value), 'label': label, 'value': value})
                assert text[start:start + len(value)] == value
            rows.append({'id': identifier, 'text': text, 'split': 'train', 'group': group,
                         'intent': intent, 'entities': entities, 'source': 'synthetic-coverage-v1',
                         'reviewed_by_human': False})
    for intent, body in INTENTS.items():
        if intent_counts[intent] < scarcity:
            add('INTENT-' + intent, intent, body)
    for label, (intent, template, value) in ENTITIES.items():
        if entity_counts[label] < scarcity:
            add('ENTITY-' + label, intent, template.format(v=value), label, value)
    report = {'source':'synthetic-coverage-v1','reviewed_by_human':False, 'scarcity_threshold':scarcity,
              'count':len(rows),'train_input_sha256':_hash(raw),'coverage_sha256':_hash(coverage_path.read_bytes()),
              'augmentation_sha256':None,'generated_intents':dict(Counter(r['intent'] for r in rows)),
              'generated_entities':dict(Counter(e['label'] for r in rows for e in r['entities'])),
              'groups':len({r['group'] for r in rows}), 'collision_guard_count':len(candidates)}
    encoded = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows).encode('utf-8')
    report['augmentation_sha256'] = _hash(encoded)
    report['combined_missing_intents'] = sorted(set(catalog['intents']) - set(intent_counts) - set(report['generated_intents']))
    report['combined_missing_entities'] = sorted(set(catalog['entities']) - set(entity_counts) - set(report['generated_entities']))
    if report['combined_missing_intents'] or report['combined_missing_entities']:
        raise ValueError('Expansion did not cover the catalog')
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(encoded)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report


def main():
    root = Path(os.environ['LOCALAPPDATA']) / 'AgendaVirtual' / 'ML' / 'weak'
    repo = Path(__file__).resolve().parents[4]
    expand(root / 'coverage.json', root / 'training.jsonl', root / 'partitions.json',
           repo / 'packages/agenda_nlu/data/corpus5000/Agenda_Virtual_ML02_5000_frases_candidatas.jsonl',
           root / 'augmentation.jsonl', repo / 'docs/ml/EVIDENCIA-AMPLIACION-SINTETICA.json')


if __name__ == '__main__':
    main()
