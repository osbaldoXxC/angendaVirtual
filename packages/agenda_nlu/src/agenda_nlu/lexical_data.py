"""Guarded weak template families for conversational Mexican Spanish."""
from .frame_data import _add_families, _development
from .refusal_templates import _family, _key

VERSION = "lexical-data-es-mx-v1"
_VALUES = {
    "EVENT_TITLE": ("revisión", "clase de dibujo", "junta de vecinos", "visita al vivero", "entrega de papeles", "charla sobre plantas", "taller de escritura creativa", "revisión del equipo de sonido"),
    "EVENT_REFERENCE": ("mi consulta dental", "la junta de vecinos", "mi clase de dibujo", "la visita al vivero", "mi entrevista laboral", "la entrega de papeles", "la charla sobre plantas", "mi revisión del equipo"),
    "DATE": ("lunes próximo", "martes entrante", "miércoles siguiente", "jueves próximo", "8 de abril", "17 de mayo", "23 de junio", "14 de agosto de 2029"),
    "TIME": ("ocho de la mañana", "nueve y cuarto", "diez y media", "once de la mañana", "dos de la tarde", "cuatro y cuarto", "15:20", "19:45"),
    "LOCATION": ("la sala azul", "el patio", "la biblioteca", "el aula verde", "el taller norte", "la oficina", "el salón grande", "la recepción"),
    "AVAILABILITY": ("disponible", "ocupada", "libre", "ocupado", "disponible", "ocupada", "libre", "ocupado"),
}
# Reorder each slot by a different, deterministic permutation across families.
# This prevents the same title from always appearing with one date or place.
def _family_spec(index, intent, pattern, fields):
    values = {}
    for position, field in enumerate(fields):
        seq = _VALUES[field]
        offset = (index * (position + 1) + position * 3) % len(seq)
        values[field] = tuple(seq[(offset + j) % len(seq)] for j in range(len(seq)))
    return intent, pattern, values

_SPECS = (
    ("CREATE_EVENT", "Para el {DATE} anota {EVENT_TITLE} a las {TIME}", ("DATE", "EVENT_TITLE", "TIME")),
    ("CREATE_EVENT", "A las {TIME} del {DATE} quiero {EVENT_TITLE}", ("TIME", "DATE", "EVENT_TITLE")),
    ("CREATE_EVENT", "En mi agenda pon {EVENT_TITLE}, el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Oye, apunta {EVENT_TITLE} para el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Separa el {DATE} a las {TIME} para {EVENT_TITLE}", ("DATE", "TIME", "EVENT_TITLE")),
    ("CREATE_EVENT", "Registra {EVENT_TITLE} en {LOCATION} el {DATE}", ("EVENT_TITLE", "LOCATION", "DATE")),
    ("CREATE_EVENT", "En {LOCATION} agenda {EVENT_TITLE} para el {DATE}", ("LOCATION", "EVENT_TITLE", "DATE")),
    ("CREATE_EVENT", "El {DATE} crea {EVENT_TITLE} en {LOCATION}", ("DATE", "EVENT_TITLE", "LOCATION")),
    ("CREATE_EVENT", "Ponme {EVENT_TITLE} en {LOCATION} a las {TIME}", ("EVENT_TITLE", "LOCATION", "TIME")),
    ("CREATE_EVENT", "A las {TIME} registra {EVENT_TITLE} en {LOCATION}", ("TIME", "EVENT_TITLE", "LOCATION")),
    ("CREATE_EVENT", "Aparta {EVENT_TITLE} el {DATE}, en {LOCATION}", ("EVENT_TITLE", "DATE", "LOCATION")),
    ("CREATE_EVENT", "Porfa apunta {EVENT_TITLE} en {LOCATION}, el {DATE}", ("EVENT_TITLE", "LOCATION", "DATE")),
    ("CREATE_EVENT", "Haz espacio para {EVENT_TITLE} el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("CREATE_EVENT", "Agrega {EVENT_TITLE} a la agenda, el {DATE} a las {TIME}", ("EVENT_TITLE", "DATE", "TIME")),
    ("UPDATE_EVENT", "A {EVENT_REFERENCE} cámbiale el lugar por {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Que {EVENT_REFERENCE} sea en {LOCATION}, cambia el lugar", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Cambia a {LOCATION} el lugar de {EVENT_REFERENCE}", ("LOCATION", "EVENT_REFERENCE")),
    ("UPDATE_EVENT", "Para {EVENT_REFERENCE} corrige el lugar: {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "En {EVENT_REFERENCE}, actualiza el sitio a {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "El lugar de {EVENT_REFERENCE} ahora será {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Ponle a {EVENT_REFERENCE} como lugar {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("UPDATE_EVENT", "Mueve el lugar de {EVENT_REFERENCE} a {LOCATION}", ("EVENT_REFERENCE", "LOCATION")),
    ("RESCHEDULE_EVENT", "Recorre {EVENT_REFERENCE} para el {DATE} a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "El {DATE} a las {TIME} queda mejor para {EVENT_REFERENCE}; muévela", ("DATE", "TIME", "EVENT_REFERENCE")),
    ("RESCHEDULE_EVENT", "Cámbiame {EVENT_REFERENCE} para el {DATE}, a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "Reagenda {EVENT_REFERENCE} el {DATE} a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("RESCHEDULE_EVENT", "Pasa al {DATE} a las {TIME} {EVENT_REFERENCE}", ("DATE", "TIME", "EVENT_REFERENCE")),
    ("RESCHEDULE_EVENT", "La nueva fecha de {EVENT_REFERENCE} será el {DATE} a las {TIME}", ("EVENT_REFERENCE", "DATE", "TIME")),
    ("QUERY_EVENTS", "¿Cuándo tengo {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "¿Me enseñas los datos de {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Busca en mi calendario {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "¿Dónde es {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Muéstrame {EVENT_REFERENCE} del {DATE}", ("EVENT_REFERENCE", "DATE")),
    ("QUERY_EVENTS", "¿Tengo {EVENT_REFERENCE} el {DATE}?", ("EVENT_REFERENCE", "DATE")),
    ("QUERY_EVENTS", "¿Qué información hay de {EVENT_REFERENCE}?", ("EVENT_REFERENCE",)),
    ("QUERY_EVENTS", "Revisa a qué hora es {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("CHECK_AVAILABILITY", "¿Estoy {AVAILABILITY} el {DATE} a las {TIME}?", ("AVAILABILITY", "DATE", "TIME")),
    ("CHECK_AVAILABILITY", "Para el {DATE} a las {TIME}, ¿estoy {AVAILABILITY}?", ("DATE", "TIME", "AVAILABILITY")),
    ("CHECK_AVAILABILITY", "Checa si estoy {AVAILABILITY} a las {TIME} del {DATE}", ("AVAILABILITY", "TIME", "DATE")),
    ("CHECK_AVAILABILITY", "Dime si estaré {AVAILABILITY} el {DATE}", ("AVAILABILITY", "DATE")),
    ("CHECK_AVAILABILITY", "A las {TIME} del {DATE}, ¿me ves {AVAILABILITY}?", ("TIME", "DATE", "AVAILABILITY")),
    ("CHECK_AVAILABILITY", "Revisa si estaré {AVAILABILITY} para el {DATE}", ("AVAILABILITY", "DATE")),
    ("REJECT_ACTION", "No, descarta la propuesta para {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("REJECT_ACTION", "Mejor no, rechaza la propuesta de {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("REJECT_ACTION", "No acepto la propuesta para {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("REJECT_ACTION", "No confirmes la propuesta de {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("REJECT_ACTION", "Descarta el cambio propuesto para {EVENT_REFERENCE}", ("EVENT_REFERENCE",)),
    ("REJECT_ACTION", "Esa propuesta para {EVENT_REFERENCE} no; recházala", ("EVENT_REFERENCE",)),
)
_FAMILIES = tuple(_family_spec(i, *spec) for i, spec in enumerate(_SPECS))
_EXTERNAL = (
    ("Compra {value}.", ("una maceta de barro", "un costal de tierra", "una escoba nueva", "un frasco de miel", "una bolsa de frijol", "una caja de té", "un paquete de avena", "un par de guantes")),
    ("¿Podrías comprar {value}?", ("un jabón neutro", "unas velas blancas", "un peine de madera", "una cubeta verde", "unas pinzas de ropa", "una bolsa de lentejas", "un recogedor azul", "una botella de aceite")),
    ("Enciende {value}.", ("la luz del patio", "el ventilador del cuarto", "la lámpara de lectura", "la tele de la cocina", "la calefacción del estudio", "el foco del pasillo", "el aire acondicionado del salón", "las luces del jardín")),
    ("Apaga {value}.", ("la luz de la entrada", "el ventilador de la sala", "la lámpara de mesa", "la tele del cuarto", "la calefacción de la casa", "el foco de la cocina", "el aire acondicionado de la oficina", "las luces del pasillo")),
)


def extend(rows, protected):
    """Append isolated weak families without mutating development inputs."""
    output = _development(rows, protected)
    counts, skipped = _add_families(output, protected, _FAMILIES, source=VERSION)
    occupied = {_key(r["text"]) for r in output} | {_key(t) for t in protected}
    groups = {r["group"] for r in output}
    ids = {r["id"] for r in output}
    for pattern, values in _EXTERNAL:
        detector, family = _family(pattern, values)
        forms = {_key(r["text"]) for r in family}
        if (len(forms) != len(family) or forms & occupied or family[0]["group"] in groups
                or any(r["id"] in ids for r in family)
                or any(detector.fullmatch(text) for text in occupied)):
            skipped += 1
            continue
        for row in family:
            row["source"] = VERSION
        output.extend(family)
        occupied.update(forms)
        groups.add(family[0]["group"])
        ids.update(r["id"] for r in family)
        counts["OUT_OF_SCOPE"] += len(family)
    return output, dict(version=VERSION, generated=sum(counts.values()), skipped_families=skipped,
                        generated_by_intent=dict(sorted(counts.items())))
