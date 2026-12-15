"""Synthetic Spanish slot templates for training; no real appointments or people.

Each pattern has unique format fields. DATE accepts bare absolute or relative
expressions, LOCATION includes its article, and EVENT_REFERENCE is a complete
noun phrase with its article. Filled mentions retain the supplied literal text.
"""


def templates():
    """Return fresh (intent, format pattern) pairs with explicit slot roles."""
    return [
        ("CREATE_EVENT", "Programa {EVENT_TITLE} para {DATE} a las {TIME} en {LOCATION}."),
        ("CREATE_EVENT", "Quiero reservar {EVENT_TITLE} para {DATE}, a las {TIME}, en {LOCATION}."),
        ("CREATE_EVENT", "En mi agenda apunta {EVENT_TITLE} para {DATE} a las {TIME}."),
        ("CREATE_EVENT", "Aparta para {DATE} un espacio titulado {EVENT_TITLE} en {LOCATION}."),
        ("CREATE_EVENT", "Añade {EVENT_TITLE} a las {TIME} para {DATE}, con el propósito de {REASON}."),
        ("CREATE_EVENT", "Registra {EVENT_TITLE} para {DATE} desde las {TIME} hasta las {END_TIME}."),
        ("CREATE_EVENT", "Reserva en {LOCATION} la actividad {EVENT_TITLE} para {DATE}, para {REASON}."),
        ("CREATE_EVENT", "Incluye en mi calendario {EVENT_TITLE} para {DATE} a las {TIME}, con sede en {LOCATION}."),
        ("QUERY_EVENTS", "¿Cuándo está prevista {EVENT_REFERENCE}?"),
        ("QUERY_EVENTS", "Busca {EVENT_REFERENCE} en mi calendario para {DATE}."),
        ("QUERY_EVENTS", "Muéstrame {EVENT_REFERENCE} que empieza a las {TIME}."),
        ("QUERY_EVENTS", "¿En qué lugar tengo {EVENT_REFERENCE} para {DATE}?"),
        ("QUERY_EVENTS", "Revisa si aparece {EVENT_REFERENCE} en {LOCATION}."),
        ("QUERY_EVENTS", "Dame los datos de {EVENT_REFERENCE} prevista para {DATE} a las {TIME}."),
        ("QUERY_EVENTS", "¿Qué eventos figuran en mi agenda para {DATE}?"),
        ("QUERY_EVENTS", "Enséñame las citas en {LOCATION} para {DATE}."),
        ("UPDATE_EVENT", "Cambia el lugar de {EVENT_REFERENCE} a {LOCATION}."),
        ("UPDATE_EVENT", "Actualiza la ubicación de {EVENT_REFERENCE}: será en {LOCATION}."),
        ("UPDATE_EVENT", "En {EVENT_REFERENCE}, establece el motivo como {REASON}."),
        ("UPDATE_EVENT", "Corrige el sitio asignado a {EVENT_REFERENCE} y pon {LOCATION}."),
        ("UPDATE_EVENT", "Para {EVENT_REFERENCE}, cambia el motivo a {REASON}."),
        ("UPDATE_EVENT", "Quiero que {EVENT_REFERENCE} tenga como sede {LOCATION}."),
        ("UPDATE_EVENT", "Modifica el motivo de {EVENT_REFERENCE} para indicar {REASON}."),
        ("UPDATE_EVENT", "Asigna {LOCATION} como lugar de {EVENT_REFERENCE}."),
        ("RESCHEDULE_EVENT", "Traslada {EVENT_REFERENCE} para {DATE} a las {TIME}."),
        ("RESCHEDULE_EVENT", "Aplaza {EVENT_REFERENCE} hasta {DATE}."),
        ("RESCHEDULE_EVENT", "Mueve {EVENT_REFERENCE} a las {TIME} para {DATE}."),
        ("RESCHEDULE_EVENT", "Quiero reprogramar {EVENT_REFERENCE} para {DATE} desde las {TIME} hasta las {END_TIME}."),
        ("RESCHEDULE_EVENT", "Deja {EVENT_REFERENCE} para {DATE} a las {TIME}."),
        ("RESCHEDULE_EVENT", "Cambia la fecha de {EVENT_REFERENCE} para {DATE}."),
        ("RESCHEDULE_EVENT", "Pasa {EVENT_REFERENCE} al horario de las {TIME} para {DATE}."),
        ("RESCHEDULE_EVENT", "Fija nuevamente {EVENT_REFERENCE} para {DATE}, con inicio a las {TIME}."),
        ("CHECK_AVAILABILITY", "¿Tengo un espacio para {DATE} a las {TIME}?"),
        ("CHECK_AVAILABILITY", "Comprueba si hay huecos para {DATE}."),
        ("CHECK_AVAILABILITY", "¿Queda tiempo para {DATE} entre las {TIME} y las {END_TIME}?"),
        ("CHECK_AVAILABILITY", "Consulta mi disponibilidad para {DATE} desde las {TIME} hasta las {END_TIME}."),
        ("CHECK_AVAILABILITY", "¿Hay un cruce de citas para {DATE} a las {TIME}?"),
        ("CHECK_AVAILABILITY", "Mira si tengo hueco a las {TIME} para {DATE}."),
        ("CHECK_AVAILABILITY", "¿Hay alguna franja sin citas para {DATE}?"),
        ("CHECK_AVAILABILITY", "Dime si mi calendario tiene disponibilidad para {DATE} a las {TIME}."),
    ]


def pairs():
    for verb, cancel, noun, title in (
        ("Marca como realizada", "Cancela", "mi cita", "«{EVENT_TITLE}»"),
        ("Completa", "Cancela", "la reunión", '"{EVENT_TITLE}"'),
        ("Da por realizada", "Cancelar", "mi reunión", "«{EVENT_TITLE}»"),
        ("Marca como completada", "Por favor, cancela", "la cita", '"{EVENT_TITLE}"'),
    ):
        for intent, command in (("COMPLETE_EVENT",verb), ("CANCEL_EVENT",cancel)):
            yield intent, f"{command} {noun} {title}."
