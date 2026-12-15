export const deletedMessages = {
  "es-MX": {
    title: "Citas disponibles para restaurar",
    description:
      "Solo se muestran las citas que cumplen las condiciones actuales. El servidor vuelve a comprobarlas al restaurar.",
    load: "Consultar",
    more: "Cargar más",
    loading: "Consultando…",
    empty: "No hay citas disponibles para restaurar.",
    error: "No se pudo consultar la lista.",
    deletedAt: "Eliminada",
    startsAt: "Inicio",
    until: "Disponible hasta",
    restore: "Restaurar",
    confirm: "Confirmar restauración",
    back: "Volver",
    warning:
      "La restauración no reactiva asignaciones ni avisos y depende de la autorización y protección vigentes.",
    success: "Restauración confirmada por el servidor.",
    conflict:
      "La cita cambió o ya no está disponible para restaurar. Consulta la lista de nuevo.",
    unavailable:
      "No se pudo confirmar la restauración. El servicio o las condiciones necesarias pueden no estar disponibles.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma operación.",
    retry: "Reintentar la misma operación",
    unavailableKey: "No se puede generar una clave segura en este dispositivo.",
  },
  "en-US": {
    title: "Appointments available to restore",
    description:
      "Only appointments meeting current conditions are shown. The server checks them again when restoring.",
    load: "Load",
    more: "Load more",
    loading: "Loading…",
    empty: "No appointments are available to restore.",
    error: "Could not load the list.",
    deletedAt: "Deleted",
    startsAt: "Starts",
    until: "Available until",
    restore: "Restore",
    confirm: "Confirm restoration",
    back: "Back",
    warning:
      "Restoration does not reactivate assignments or reminders and depends on current authorization and protection.",
    success: "Restoration confirmed by the server.",
    conflict:
      "The appointment changed or is no longer available for restoration. Load the list again.",
    unavailable:
      "Restoration could not be confirmed. The service or required conditions may be unavailable.",
    uncertain: "The result could not be confirmed. Retry the same operation.",
    retry: "Retry the same operation",
    unavailableKey: "This device cannot generate a secure request key.",
  },
} as const;
