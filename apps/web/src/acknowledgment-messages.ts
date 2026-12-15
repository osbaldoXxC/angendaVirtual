export const acknowledgmentMessages = {
  "es-MX": {
    title: "Responsables y acuse",
    appointment: "Identificador de cita",
    load: "Consultar responsables",
    more: "Cargar más",
    loading: "Consultando…",
    empty: "No hay responsables visibles en esta página.",
    error: "No se pudo consultar la información.",
    revision: "Revisión",
    person: "Responsable",
    pending: "Acuse pendiente",
    acknowledged: "Acusado",
    unavailable: "Acuse no disponible",
    acknowledge: "Acusar mi asignación",
    confirm: "Confirmar acuse",
    warning:
      "Solo puedes acusar tu propia asignación. El acuse no marca la cita como realizada.",
    back: "Volver",
    success: "Acuse confirmado por el servidor.",
    conflict:
      "La revisión cambió o la asignación ya no está disponible. Consulta de nuevo.",
    uncertain:
      "No se pudo confirmar el resultado. Puedes reintentar el mismo acuse.",
    retry: "Reintentar el mismo acuse",
    blocked:
      "No se pudo confirmar el acuse. El servicio o las condiciones necesarias pueden no estar disponibles.",
    completeOwn: "Marcar mi asignación realizada",
    confirmComplete: "Confirmar realización individual",
    completeWarning:
      "Solo puedes finalizar tu propia asignación y requiere acuse vigente. La cita completa solo finalizará cuando corresponda.",
    completed: "Asignación realizada",
    completionUncertain:
      "No se pudo confirmar la realización. Puedes reintentar la misma operación.",
    completionBlocked:
      "No se pudo confirmar la realización. El servicio o las condiciones necesarias pueden no estar disponibles.",
    ownComplete:
      "Tu asignación quedó realizada; la cita aún no está finalizada.",
    allComplete: "Tu asignación y la cita quedaron realizadas.",
    retryAction: "Reintentar la misma operación",
    remove: "Retirar responsable si eres propietario",
    confirmRemove: "Confirmar retirada",
    removeWarning:
      "Solo el propietario puede retirar al responsable. La retirada del último responsable no finaliza la cita ni asigna a otra persona.",
    removeBlocked:
      "No se pudo confirmar la retirada. El servicio o las condiciones necesarias pueden no estar disponibles.",
    removeUncertain:
      "No se pudo confirmar la retirada. Reintenta la misma operación.",
    removeSuccess: "Retirada confirmada por el servidor.",
    noKey: "No se puede generar una clave segura en este dispositivo.",
  },
  "en-US": {
    title: "Assignees and acknowledgment",
    appointment: "Appointment identifier",
    load: "Load assignees",
    more: "Load more",
    loading: "Loading…",
    empty: "No assignees are visible on this page.",
    error: "Could not load the information.",
    revision: "Revision",
    person: "Responsible person",
    pending: "Acknowledgment pending",
    acknowledged: "Acknowledged",
    unavailable: "Acknowledgment unavailable",
    acknowledge: "Acknowledge my assignment",
    confirm: "Confirm acknowledgment",
    warning:
      "You can acknowledge only your own assignment. Acknowledgment does not complete the appointment.",
    back: "Back",
    success: "Acknowledgment confirmed by the server.",
    conflict:
      "The revision changed or the assignment is no longer available. Load it again.",
    uncertain:
      "The result could not be confirmed. You can retry the same acknowledgment.",
    retry: "Retry the same acknowledgment",
    blocked:
      "The acknowledgment could not be confirmed. The service or required conditions may be unavailable.",
    completeOwn: "Mark my assignment complete",
    confirmComplete: "Confirm individual completion",
    completeWarning:
      "You can complete only your own assignment and it requires current acknowledgment. The appointment completes only when appropriate.",
    completed: "Assignment completed",
    completionUncertain:
      "Completion could not be confirmed. You can retry the same operation.",
    completionBlocked:
      "Completion could not be confirmed. The service or required conditions may be unavailable.",
    ownComplete:
      "Your assignment is complete; the appointment is not yet complete.",
    allComplete: "Your assignment and the appointment are complete.",
    retryAction: "Retry the same operation",
    remove: "Remove assignee if you are the owner",
    confirmRemove: "Confirm removal",
    removeWarning:
      "Only the owner can remove an assignee. Removing the last assignee does not complete the appointment or assign anyone else.",
    removeBlocked:
      "The removal could not be confirmed. The service or required conditions may be unavailable.",
    removeUncertain:
      "The removal could not be confirmed. Retry the same operation.",
    removeSuccess: "Removal confirmed by the server.",
    noKey: "This device cannot generate a secure request key.",
  },
} as const;
