"""Handwritten synthetic language families, with explicit semantic slots.

These templates are training designs, not owner-reviewed decisions and not
permission to act. Placeholder values must be fictitious, grammatical phrases.
"""

_TEMPLATES = {
    'DELETE_EVENT': (
        'Elimina de mi agenda {EVENT_REFERENCE}',
        'Mueve {EVENT_REFERENCE} a las citas eliminadas',
        'Solicito la eliminación lógica de {EVENT_REFERENCE}',
        'Envía a eliminadas {EVENT_REFERENCE}',
        'Pon {EVENT_REFERENCE} en la papelera de la agenda',
    ),
    'RESTORE_EVENT': (
        'Restaura {EVENT_REFERENCE} de las citas eliminadas',
        'Recupera {EVENT_REFERENCE} que eliminé',
        'Devuelve a mi agenda {EVENT_REFERENCE} eliminada',
        'Saca de eliminadas {EVENT_REFERENCE}',
        'Vuelve a poner en la agenda {EVENT_REFERENCE} que estaba eliminada',
    ),
    'SHARE_EVENT': (
        'Comparte {EVENT_REFERENCE}',
        'Quiero compartir {EVENT_REFERENCE}',
        'Solicito compartir {EVENT_REFERENCE}',
        'Necesito compartir {EVENT_REFERENCE}',
        'Por favor comparte {EVENT_REFERENCE}',
    ),
    'CONFIRM_ACTION': (
        'Confirmo esta propuesta para {EVENT_REFERENCE}',
        'Acepto la propuesta individual sobre {EVENT_REFERENCE}',
        'Sí, confirmo la propuesta de {EVENT_REFERENCE}',
        'Da por confirmada esta propuesta para {EVENT_REFERENCE}',
        'Estoy de acuerdo con la propuesta relativa a {EVENT_REFERENCE}',
    ),
    'QUERY_CHANGE_REQUESTS': (
        'Muestra el estado de {REQUEST_REFERENCE}',
        'Consulta {REQUEST_REFERENCE} en mis solicitudes de cambio',
        '¿Cuál es el estado de {REQUEST_REFERENCE}?',
        'Quiero ver los detalles de {REQUEST_REFERENCE}',
        'Busca entre mis solicitudes de cambio {REQUEST_REFERENCE}',
    ),
    'ACKNOWLEDGE_EVENT': (
        'Acuso recibo de mi asignación para {EVENT_REFERENCE}',
        'Registro que recibí mi asignación de {EVENT_REFERENCE}',
        'Dejo constancia de haber recibido mi asignación para {EVENT_REFERENCE}',
        'Marcar como recibida mi asignación de {EVENT_REFERENCE}',
        'Reconozco la recepción de mi asignación para {EVENT_REFERENCE}',
    ),
    'REMOVE_ASSIGNEE': (
        'Retira a {ASSIGNEE} de los responsables de {EVENT_REFERENCE}',
        'Quita a {ASSIGNEE} de la asignación de {EVENT_REFERENCE}',
        'Deja de asignar a {ASSIGNEE} a {EVENT_REFERENCE}',
        'Remueve a {ASSIGNEE} de la lista de responsables de {EVENT_REFERENCE}',
        'Excluye a {ASSIGNEE} como responsable de {EVENT_REFERENCE}',
    ),
    'ADD_COMMENT': (
        'Añade a {EVENT_REFERENCE} el comentario: {COMMENT}',
        'Escribe en {EVENT_REFERENCE} este comentario: {COMMENT}',
        'Agrega el comentario {COMMENT} a {EVENT_REFERENCE}',
        'Deja en {EVENT_REFERENCE} un comentario que diga {COMMENT}',
        'Registra en {EVENT_REFERENCE} el comentario siguiente: {COMMENT}',
    ),
    'CHECK_AVAILABILITY': (
        'Consulta mi disponibilidad para {DATE}',
        '¿Tengo disponibilidad para {DATE}?',
        'Revisa si estoy disponible para {DATE}',
        '¿Tengo tiempo libre {DATE}?',
        'Dime mi disponibilidad para {DATE}',
    ),
    'ASSIGN_EVENT': (
        'Asigna {EVENT_REFERENCE} a {ASSIGNEE}',
        'Pon a {ASSIGNEE} como responsable de {EVENT_REFERENCE}',
        'Agrega a {ASSIGNEE} como responsable de {EVENT_REFERENCE}',
        'Designa a {ASSIGNEE} para hacerse cargo de {EVENT_REFERENCE}',
        'Encomienda {EVENT_REFERENCE} a {ASSIGNEE}',
    ),
    'UPDATE_EVENT': (
        'Modifica {EVENT_REFERENCE} mediante esta acción: {CHANGE}',
        'En {EVENT_REFERENCE} quiero {CHANGE}',
        'Solicito {CHANGE} en {EVENT_REFERENCE}',
        'Edita {EVENT_REFERENCE} con este cambio: {CHANGE}',
        'Para {EVENT_REFERENCE} necesito {CHANGE}',
    ),
    'COMPLETE_EVENT': (
        'Marca como realizada {EVENT_REFERENCE}',
        'Registra que completé {EVENT_REFERENCE}',
        'Indica que ya realicé {EVENT_REFERENCE}',
        'Deja constancia de que hice {EVENT_REFERENCE}',
        'Señala {EVENT_REFERENCE} como completada por mí',
    ),
    'QUERY_EVENTS': (
        'Consulta mis citas para {DATE}',
        '¿Qué citas tengo previstas para {DATE}?',
        'Muéstrame mi agenda para {DATE}',
        'Quiero ver las citas previstas para {DATE}',
        '¿Qué actividades aparecen en mi agenda para {DATE}?',
    ),
    'UPDATE_CHANGE_REQUEST': (
        'Modifica {REQUEST_REFERENCE}: {CHANGE}',
        'Actualiza {REQUEST_REFERENCE} con este cambio: {CHANGE}',
        'Edita {REQUEST_REFERENCE} para indicar {CHANGE}',
        'En {REQUEST_REFERENCE} quiero {CHANGE}',
        'Cambia los datos de {REQUEST_REFERENCE}: {CHANGE}',
    ),
    'REASSIGN_EVENT': (
        'Reasigna {EVENT_REFERENCE} a {ASSIGNEE}',
        'Sustituye al responsable de {EVENT_REFERENCE} por {ASSIGNEE}',
        'Cambia el responsable actual de {EVENT_REFERENCE} a {ASSIGNEE}',
        'Pasa la responsabilidad de {EVENT_REFERENCE} a {ASSIGNEE}',
        'Designa a {ASSIGNEE} en lugar del responsable actual de {EVENT_REFERENCE}',
    ),
    'RESCHEDULE_EVENT': (
        'Reprograma {EVENT_REFERENCE} para {DATE}',
        'Mueve {EVENT_REFERENCE} para {DATE}',
        'Cambia la fecha de {EVENT_REFERENCE} para {DATE}',
        'Pasa {EVENT_REFERENCE} para {DATE}',
        'Aplaza {EVENT_REFERENCE} hasta {DATE}',
    ),
    'OUT_OF_SCOPE': (
        'Compra boletos de avión para mi familia',
        'Envía un correo personal a mi vecina',
        'Reserva una mesa en un restaurante',
        'Traduce este párrafo al francés',
        'Busca un hotel para las vacaciones',
        'Escribe un poema sobre el mar',
        'Consulta el pronóstico del tiempo',
    ),
}


def templates():
    """Yield intent and pattern pairs in stable order; no examples are rendered."""
    for intent, patterns in _TEMPLATES.items():
        for pattern in patterns:
            yield intent, pattern
