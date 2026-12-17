export const editorMessages = {
  "es-MX": {
    categoryUnavailable:
      "La agenda o alguna categoría ya no está disponible. Vuelve a consultar el catálogo.",
    create: "Crear cita",
    edit: "Editar cita",
    cancel: "Cancelar cita",
    delete: "Eliminar cita",
    confirmDelete: "Confirmar eliminación",
    deleteWarning:
      "Se eliminará lógicamente la cita. Si era compartida, al restaurarla seguirá privada. Podrás intentar restaurarla inmediatamente después.",
    restore: "Restaurar cita",
    confirmRestore: "Confirmar restauración",
    restoreWarning:
      "La restauración está limitada por las condiciones del servidor y no reactiva asignaciones ni avisos. También puedes consultar las citas disponibles para restaurar.",
    transitionUnavailable:
      "No se pudo completar la operación. Puede haber restricciones de estado, plazo, permisos o protección de recuperación.",
    complete: "Marcar realizada",
    confirmComplete: "Confirmar realización",
    completeWarning:
      "Solo el propietario puede marcar realizada una cita sin responsables vigentes.",
    completeUnavailable:
      "No fue posible finalizar: revisa responsables y solicitudes pendientes, o intenta más tarde si el servicio no está disponible.",
    newAppointment: "Nueva cita",
    calendarId: "Identificador de la agenda",
    title: "Título",
    reason: "Motivo",
    place: "Lugar",
    address: "Dirección",
    modality: "Modalidad",
    inPerson: "Presencial",
    virtual: "Virtual",
    phone: "Telefónica",
    priority: "Prioridad",
    low: "Baja",
    normal: "Normal",
    high: "Alta",
    urgent: "Urgente",
    visibility: "Visibilidad",
    private: "Privada",
    shared: "Compartida",
    zone: "Zona horaria IANA",
    start: "Inicio con desplazamiento UTC",
    end: "Fin con desplazamiento UTC (opcional)",
    timeHint:
      "Usa fecha y hora con segundos y desplazamiento explícito: AAAA-MM-DDTHH:MM:SS±HH:MM, o Z para UTC.",
    save: "Guardar",
    confirmCancel: "Confirmar cancelación",
    back: "Volver",
    sent: "Guardando…",
    overlap: "Existe un cruce de horario. ¿Deseas continuar?",
    confirmOverlap: "Confirmar y continuar",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma operación para evitar duplicados.",
    retry: "Reintentar la misma operación",
    unavailable:
      "No fue posible escribir: el servicio o la protección de recuperación no están disponibles. Reintenta la misma operación.",
    conflict:
      "La cita cambió o ya no admite esta operación. Vuelve a consultar sus datos.",
    invalidTime:
      "Revisa la fecha, la hora y la zona. Si la hora se repite, indica el desplazamiento UTC de la opción que prefieras.",
    invalidRange: "El fin debe ser posterior al inicio.",
    invalid:
      "Revisa los campos. La dirección es obligatoria en citas presenciales.",
    success: "Cambio confirmado.",
    created: "Cita creada.",
    id: "Identificador",
    removeEnd: "Quitar la hora de fin",
    existingStart: "Inicio registrado (UTC)",
    existingEnd: "Fin registrado (UTC)",
    cancelWarning:
      "Esta acción cancela la cita y sus avisos pendientes, pero conserva el historial. Las solicitudes de cambio vigentes o una entrega incierta pueden impedirla.",
    current: "Revisión",
    close: "Cerrar",
    inputLocked: "Los datos quedan bloqueados hasta confirmar el resultado.",
  },
  "en-US": {
    categoryUnavailable:
      "The calendar or a category is no longer available. Reload the catalog.",
    create: "Create appointment",
    edit: "Edit appointment",
    cancel: "Cancel appointment",
    delete: "Delete appointment",
    confirmDelete: "Confirm deletion",
    deleteWarning:
      "The appointment will be logically deleted. If shared, it will remain private on restoration. You can try to restore it immediately afterward.",
    restore: "Restore appointment",
    confirmRestore: "Confirm restoration",
    restoreWarning:
      "Restoration is subject to server conditions and does not reactivate assignments or reminders. You can also view appointments available for restoration.",
    transitionUnavailable:
      "The operation could not be completed. State, retention, permission, or recovery protection may restrict it.",
    complete: "Mark complete",
    confirmComplete: "Confirm completion",
    completeWarning:
      "Only the owner can complete an appointment with no current assignees.",
    completeUnavailable:
      "Could not complete: check assignees and pending requests, or try again later if the service is unavailable.",
    newAppointment: "New appointment",
    calendarId: "Calendar identifier",
    title: "Title",
    reason: "Reason",
    place: "Place",
    address: "Address",
    modality: "Modality",
    inPerson: "In person",
    virtual: "Virtual",
    phone: "Phone",
    priority: "Priority",
    low: "Low",
    normal: "Normal",
    high: "High",
    urgent: "Urgent",
    visibility: "Visibility",
    private: "Private",
    shared: "Shared",
    zone: "IANA time zone",
    start: "Start with UTC offset",
    end: "End with UTC offset (optional)",
    timeHint:
      "Use a date and time with seconds and an explicit offset: YYYY-MM-DDTHH:MM:SS±HH:MM, or Z for UTC.",
    save: "Save",
    confirmCancel: "Confirm cancellation",
    back: "Back",
    sent: "Saving…",
    overlap: "There is a schedule conflict. Do you want to continue?",
    confirmOverlap: "Confirm and continue",
    uncertain:
      "The result could not be confirmed. Retry the same operation to avoid duplicates.",
    retry: "Retry the same operation",
    unavailable:
      "The write could not be completed: the service or recovery protection is unavailable. Retry the same operation.",
    conflict:
      "The appointment changed or no longer allows this action. Look it up again.",
    invalidTime:
      "Check the date, time and time zone. If the hour occurs twice, enter the UTC offset for the occurrence you want.",
    invalidRange: "The end must be after the start.",
    invalid:
      "Check the fields. An address is required for in-person appointments.",
    success: "Change confirmed.",
    created: "Appointment created.",
    id: "Identifier",
    removeEnd: "Remove the end time",
    existingStart: "Current start (UTC)",
    existingEnd: "Current end (UTC)",
    cancelWarning:
      "This cancels the appointment and its pending reminders while preserving history. Active change requests or an uncertain delivery can prevent cancellation.",
    current: "Revision",
    close: "Close",
    inputLocked: "Fields stay locked until the result is confirmed.",
  },
} as const;
