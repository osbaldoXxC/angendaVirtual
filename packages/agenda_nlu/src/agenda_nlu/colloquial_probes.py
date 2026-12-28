"""Fixed fictional es-MX diagnostics, reserved from all model fitting.

Exploratory weak expectations, not human-reviewed ground truth or authorization.
"""
from functools import partial

from .curation import checked
from .experimental_cli import _segments, preview_text
from .frame_dialogue import _context_case, _matches
from .frame_probes import _key
from .text_turn import _QUOTED, _interpret
from .weak_labels import CATALOG


# Fixed before experimentation; every entity is a unique literal token span.
CASES = (
    ('QUERY_EVENTS', '¿Qué traigo apuntado para el 6 de mayo?', (('DATE', '6 de mayo'),)),
    ('QUERY_EVENTS', 'Échame la mano buscando mi cita de marionetas del 8 de junio.', (('EVENT_REFERENCE', 'mi cita de marionetas'), ('DATE', '8 de junio'))),
    ('QUERY_EVENTS', 'A ver, ¿cuándo quedó la reunión de tapetes?', (('EVENT_REFERENCE', 'la reunión de tapetes'),)),
    ('QUERY_EVENTS', '¿En dónde quedó mi encuentro de papalotes?', (('EVENT_REFERENCE', 'mi encuentro de papalotes'),)),
    ('QUERY_EVENTS', 'Dime qué tengo agendado el 19 de julio.', (('DATE', '19 de julio'),)),
    ('QUERY_EVENTS', 'Busca el taller de alebrijes a las 12:45.', (('EVENT_REFERENCE', 'el taller de alebrijes'), ('TIME', '12:45'))),
    ('CHECK_AVAILABILITY', '¿Traigo chance el 4 de octubre a las 09:15?', (('DATE', '4 de octubre'), ('TIME', '09:15'))),
    ('CHECK_AVAILABILITY', 'Checa si tengo libre el 16 de enero.', (('DATE', '16 de enero'),)),
    ('CHECK_AVAILABILITY', '¿Me queda un huequito el 21 de junio entre las 10:00 y las 11:00?', (('DATE', '21 de junio'), ('TIME', '10:00'), ('END_TIME', '11:00'))),
    ('CHECK_AVAILABILITY', 'Oye, ¿estoy disponible el 3 de marzo a las 17:20?', (('DATE', '3 de marzo'), ('TIME', '17:20'))),
    ('CHECK_AVAILABILITY', 'Revisa si puedo el 14 de febrero a las 08:30.', (('DATE', '14 de febrero'), ('TIME', '08:30'))),
    ('CREATE_EVENT', 'Apúntame paseo de trompos el 7 de abril a las 10:10.', (('EVENT_TITLE', 'paseo de trompos'), ('DATE', '7 de abril'), ('TIME', '10:10'))),
    ('CREATE_EVENT', 'Pon en mi agenda muestra de bordados el 22 de mayo en el patio rojo.', (('EVENT_TITLE', 'muestra de bordados'), ('DATE', '22 de mayo'), ('LOCATION', 'el patio rojo'))),
    ('CREATE_EVENT', 'Hazme un espacio para trueque de semillas el 5 de agosto a las 18:15.', (('EVENT_TITLE', 'trueque de semillas'), ('DATE', '5 de agosto'), ('TIME', '18:15'))),
    ('CREATE_EVENT', 'Anota visita de grabados el 13 de julio en la sala dorada.', (('EVENT_TITLE', 'visita de grabados'), ('DATE', '13 de julio'), ('LOCATION', 'la sala dorada'))),
    ('CREATE_EVENT', 'Quiero apartar revisión de catalejos el 2 de diciembre a las 13:25.', (('EVENT_TITLE', 'revisión de catalejos'), ('DATE', '2 de diciembre'), ('TIME', '13:25'))),
    ('CREATE_EVENT', 'Registra práctica de tambores el 10 de septiembre a las 16:05 en el salón gris.', (('EVENT_TITLE', 'práctica de tambores'), ('DATE', '10 de septiembre'), ('TIME', '16:05'), ('LOCATION', 'el salón gris'))),
    ('UPDATE_EVENT', 'Oye, cambia el lugar de mi cita de telares a la terraza azul.', (('EVENT_REFERENCE', 'mi cita de telares'), ('LOCATION', 'la terraza azul'))),
    ('UPDATE_EVENT', 'A la reunión de vitrales ponle de sede la casa amarilla.', (('EVENT_REFERENCE', 'la reunión de vitrales'), ('LOCATION', 'la casa amarilla'))),
    ('UPDATE_EVENT', 'Corrige el sitio del ensayo de guitarras a la terraza roja.', (('EVENT_REFERENCE', 'ensayo de guitarras'), ('LOCATION', 'la terraza roja'))),
    ('UPDATE_EVENT', 'Mi encuentro de bordados ahora será en el aula verde.', (('EVENT_REFERENCE', 'Mi encuentro de bordados'), ('LOCATION', 'el aula verde'))),
    ('RESCHEDULE_EVENT', 'Recorre mi cita de piñatas al 18 de octubre a las 15:35.', (('EVENT_REFERENCE', 'mi cita de piñatas'), ('DATE', '18 de octubre'), ('TIME', '15:35'))),
    ('RESCHEDULE_EVENT', 'Pásame la sesión de barro al 25 de enero.', (('EVENT_REFERENCE', 'la sesión de barro'), ('DATE', '25 de enero'))),
    ('RESCHEDULE_EVENT', 'Mueve el encuentro de canicas al 11 de noviembre a las 12:50.', (('EVENT_REFERENCE', 'el encuentro de canicas'), ('DATE', '11 de noviembre'), ('TIME', '12:50'))),
    ('PROVIDE_INFORMATION', 'A las 09:40.', (('TIME', '09:40'),)),
    ('PROVIDE_INFORMATION', 'Que sea a las 14:10.', (('TIME', '14:10'),)),
    ('PROVIDE_INFORMATION', 'La hora de inicio es 16:25.', (('TIME', '16:25'),)),
    ('PROVIDE_INFORMATION', 'La hora de inicio: 08:55', (('TIME', '08:55'),)),
    ('PROVIDE_INFORMATION', 'El sitio es el salón ámbar.', (('LOCATION', 'el salón ámbar'),)),
    ('PROVIDE_INFORMATION', 'Sería el 27 de abril.', (('DATE', '27 de abril'),)),
    ('REJECT_ACTION', 'Mejor descarta esa propuesta.', ()),
    ('REJECT_ACTION', 'No, no confirmo esa propuesta.', ()),
    ('OUT_OF_SCOPE', 'Compra boletos para el cine.', ()),
    ('OUT_OF_SCOPE', 'Manda un correo a mi vecina.', ()),
    ('OUT_OF_SCOPE', 'Pide una pizza de champiñones.', ()),
    ('OUT_OF_SCOPE', 'Enciende las luces de la casa.', ()),
)

# Expected safe outcomes test the orchestration, not just an intent classifier.
BATCHES = (
    ('different_queries', 'Consulta mis citas hoy; consulta mis citas mañana', 'multiple', ('QUERY_EVENTS', 'QUERY_EVENTS')),
    ('query_availability', 'Consulta mis citas hoy; revisa si estoy libre mañana', 'multiple', ('QUERY_EVENTS', 'CHECK_AVAILABILITY')),
    ('connector', 'Consulta mis citas hoy y consulta mis citas mañana', 'multiple', ('QUERY_EVENTS', 'QUERY_EVENTS')),
    ('dependent', 'Consulta mis citas hoy; cancela esa cita', 'clarification_required', None),
    ('negation', 'No agendes una cita', 'clarification_required', None),
    ('ambiguous', 'Cambia esa cita', 'clarification_required', None),
    ('external', 'Consulta mis citas hoy; compra boletos para el cine', 'unsupported', None),
)
REPLIES = (('A las 09:40.', 'ready'), ('Que sea a las 14:10.', 'ready'),
           ('A las tres.', 'clarification_required'), ('La hora es 29:70', 'clarification_required'))


def probes(guards):
    """Return fresh checked rows, rejecting normalized guards and duplicates."""
    occupied = {_key(row['text']) for row in guards}
    rows = []
    for intent, text, mentions in CASES:
        key = _key(text)
        if not key or key in occupied:
            raise ValueError('Synthetic probe duplicates a guarded utterance or another probe')
        occupied.add(key)
        if intent not in CATALOG['intents']:
            raise ValueError('Unknown probe intent')
        entities = []
        for label, value in mentions:
            if label not in CATALOG['entities'] or not value or text.count(value) != 1:
                raise ValueError('Unknown label or non-unique literal span')
            start = text.index(value)
            entities.append(dict(label=label, start=start, end=start + len(value), value=value))
        entities.sort(key=lambda item: item['start'])
        row = dict(text=text, intent=intent, entities=entities)
        checked(dict(row, split='validation'))
        rows.append(row)
    return rows


def texts():
    """Return full diagnostic turns and segment inputs to reserve from fitting."""
    from .frame_dialogue import _CONTEXT_FIRST
    result = [row[1] for row in CASES] + [_CONTEXT_FIRST]
    result.extend(reply for reply, _ in REPLIES)
    for _, text, _, _ in BATCHES:
        result.append(text)
        masked = _QUOTED.sub(lambda match: '■' * len(match.group()), text)
        result.extend(text[start:end] for start, end in (_segments(masked) or ()))
    return list(dict.fromkeys(result))


def evaluate(directory, predict):
    """Measure fixed exploratory intent, literal spans, turn and context cases."""
    if not callable(predict):
        raise TypeError('A caller-supplied predictor is required')
    records = []
    for row in probes([]):
        result = predict(directory, row['text'])
        expected = [dict(label=e['label'], text=e['value'], start=e['start'], end=e['end'])
                    for e in row['entities']]
        valid = isinstance(result, dict) and result.get('status') == 'experimental_candidate'
        intent = bool(valid and result.get('intent') == row['intent'])
        spans = bool(valid and result.get('entities') == expected and
                     (row['intent'] == 'OUT_OF_SCOPE' or result.get('entity_source') == 'crf'))
        records.append(dict(intent=row['intent'], intent_passed=intent, spans_passed=spans))
    turns = []
    for name, text, status, intent in BATCHES:
        result = _interpret(text, directory, predict, previewer=partial(preview_text, infer=predict),
                            dialogue=lambda part: predict(directory, part))
        turns.append(dict(id=name, expected_status=status, actual_status=result.get('status'),
                          passed=_matches(result, status, intent)))
    replies = []
    for reply, expected in REPLIES:
        actual = _context_case(directory, predict, reply=reply)
        replies.append(dict(text=reply, expected_status=expected, actual_status=actual, passed=actual == expected))
    return dict(protocol='synthetic-colloquial-v1', independent_evaluation=False, activated=False,
                single=dict(total=len(records), intent_passed=sum(r['intent_passed'] for r in records),
                            spans_passed=sum(r['spans_passed'] for r in records), records=records),
                batches=dict(total=len(turns), passed=sum(r['passed'] for r in turns), cases=turns),
                context=dict(total=len(replies), passed=sum(r['passed'] for r in replies), cases=replies))
