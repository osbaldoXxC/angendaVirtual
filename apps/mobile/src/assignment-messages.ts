export const assignmentMessages = {
  "es-MX": {
    assign: "Asignar responsable",
    description:
      "El propietario puede elegirse o seleccionar un asistente con vínculo vigente. El servidor verificará si puede asignarse.",
    id: "Identificador del responsable",
    links: "Consultar asistentes vinculados",
    selectSelf: "Elegirme a mí",
    more: "Cargar más",
    loading: "Consultando…",
    noLinks: "No hay asistentes en esta página.",
    linkError: "No se pudieron consultar los vínculos.",
    select: "Elegir",
    confirm: "Confirmar asignación",
    warning: "¿Asignar este responsable a la cita?",
    back: "Volver",
    close: "Cerrar",
    invalid: "Revisa el identificador.",
    unavailable:
      "No se pudo confirmar la asignación. La cita, el vínculo o el servicio pueden no estar disponibles.",
    conflict:
      "La cita cambió o ya existe la asignación. Consulta de nuevo el detalle.",
    denied: "La cita o el responsable no están disponibles para esta cuenta.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma operación.",
    retry: "Reintentar la misma operación",
    noKey: "No se puede generar una clave segura en este dispositivo.",
    success: "Asignación confirmada. Consulta el detalle actualizado.",
  },
  "en-US": {
    assign: "Assign a responsible person",
    description:
      "The owner can choose themselves or a linked assistant. The server will check whether the person can be assigned.",
    id: "Responsible person identifier",
    links: "Load linked assistants",
    selectSelf: "Choose myself",
    more: "Load more",
    loading: "Loading…",
    noLinks: "There are no assistants on this page.",
    linkError: "Could not load links.",
    select: "Choose",
    confirm: "Confirm assignment",
    warning: "Assign this person to the appointment?",
    back: "Back",
    close: "Close",
    invalid: "Check the identifier.",
    unavailable:
      "The assignment could not be confirmed. The appointment, link, or service may be unavailable.",
    conflict:
      "The appointment changed or the assignment already exists. Open the details again.",
    denied: "The appointment or person is unavailable for this account.",
    uncertain: "The result could not be confirmed. Retry the same operation.",
    retry: "Retry the same operation",
    noKey: "This device cannot generate a secure request key.",
    success: "Assignment confirmed. Open the updated details.",
  },
} as const;
