"""Fixed synthetic development probes. These are never training or blind data."""
from collections import Counter
import re
from unicodedata import normalize

from .semantic_catalog import load_catalog
from .weak_training import turn_predictor

# Written independently from the training templates. Dialogue examples assess
# lexical intent only. The server must still resolve history and authority.
PROBES = {
    "CREATE_EVENT": ("Aparta un espacio para mi cita con Daniela", "Quiero agendar una junta por la tarde"),
    "UPDATE_EVENT": ("Corrige la dirección de la sesión de hoy", "Ponle otro título a mi próxima cita"),
    "RESCHEDULE_EVENT": ("Recorre la sesión de tutoría al día siguiente", "Quiero mover mi próxima cita a las cinco"),
    "CANCEL_EVENT": ("Cancela por favor la reunión de contabilidad", "Necesito cancelar la consulta dental"),
    "DELETE_EVENT": ("Quiero mandar a la papelera la junta de finanzas", "¿Podrías borrar la cita de nutrición?"),
    "ASSIGN_EVENT": ("Que Irene se haga cargo de la visita", "Pon a Jaime como responsable de la reunión"),
    "ACKNOWLEDGE_EVENT": ("Confirmo que recibí la asignación de la consulta", "Ya recibí el encargo de la visita"),
    "COMPLETE_EVENT": ("Da por terminada mi tarea de la cita", "Ya cumplí con mi parte de la reunión"),
    "QUERY_EVENTS": ("Enséñame los eventos de esta quincena", "¿Qué reuniones tengo para el próximo mes?"),
    "CHECK_AVAILABILITY": ("¿Tengo algún hueco libre al mediodía?", "¿A qué horas estoy disponible esta tarde?"),
    "SET_REMINDER": ("Pon una alerta media hora antes de mi consulta", "Quisiera un aviso previo a la junta"),
    "APPROVE_CHANGE_REQUEST": ("Acepta la petición de cambiar la hora", "Doy mi aprobación a la solicitud de mover la junta"),
    "PROVIDE_INFORMATION": ("El dato que faltaba es a las once", "El lugar que me preguntaste es el auditorio"),
    "CONFIRM_ACTION": ("Sí, procede con esa propuesta", "Adelante con el cambio propuesto"),
    "REJECT_ACTION": ("Descarta lo que me acabas de proponer", "Mejor no hagas esa operación"),
    "OUT_OF_SCOPE": ("Manda un email de felicitación a Rocío", "Adquiere dos maletas para mi viaje"),
    "ADD_COMMENT": ("Deja un comentario que diga traer la carpeta", "Anota en los comentarios de la visita que falta la firma"),
    "EDIT_OWN_COMMENT": ("Corrige el comentario que puse en la sesión", "Quisiera modificar mi nota en los comentarios"),
    "RESTORE_EVENT": ("Recupera la entrevista de la papelera", "Devuelve a mi agenda la cita borrada"),
    "REASSIGN_EVENT": ("Pasa la responsabilidad de la cita de Eva a Martín", "Reemplaza a Gabriel por Sara como responsable"),
    "REMOVE_ASSIGNEE": ("Saca a Lidia de la lista de responsables", "Retira la asignación de la consulta a Mateo"),
    "SET_VISIBILITY": ("Quiero que solo yo vea la cita del mediodía", "Cambia a compartida la visibilidad de la asesoría"),
    "SHARE_EVENT": ("Dale acceso a Beatriz a la cita del dentista", "Comparte la reunión trimestral con Rodrigo"),
    "REJECT_CHANGE_REQUEST": ("Declina la petición de reprogramar la consulta", "Quiero rechazar la solicitud para cambiar el sitio"),
    "WITHDRAW_CHANGE_REQUEST": ("Anula la petición de cambio que hice ayer", "Quiero retirar mi petición de mover la consulta"),
    "UPDATE_CHANGE_REQUEST": ("Corrige la hora propuesta en mi petición de cambio", "Ajusta el motivo de la solicitud que mandé"),
    "QUERY_CHANGE_REQUESTS": ("¿Hay peticiones de cambio por revisar?", "Lista los cambios solicitados que siguen pendientes"),
    "DELETE_OWN_COMMENT": ("Suprime el comentario que dejé en la junta", "Quiero borrar la nota que publiqué como comentario"),
}


def key(text):
    return " ".join(re.findall(r"\w+", normalize("NFKC", text).casefold()))


def probes(guards):
    if set(PROBES) != set(load_catalog()["intents"]):
        raise ValueError("Probe catalog mismatch")
    occupied = {key(row["text"]) for row in guards}
    selected = []
    for intent, texts in PROBES.items():
        for text in texts:
            canonical = key(text)
            if canonical in occupied:
                raise ValueError("Synthetic probe duplicates a guarded utterance")
            occupied.add(canonical)
            selected.append((intent, text))
    return selected


def score_probes(directory, examples):
    predict = turn_predictor(directory)
    total = Counter()
    correct = Counter()
    for expected, text in examples:
        total[expected] += 1
        correct[expected] += int(predict(directory, text)["intent"] == expected)
    return {"correct": sum(correct.values()), "samples": sum(total.values()),
            "by_intent": {name: {"correct": correct[name], "samples": count}
                          for name, count in sorted(total.items())}}
