export const commentsMessages = {
  "es-MX": {
    title: "Comentarios",
    load: "Consultar comentarios",
    more: "Cargar más",
    loading: "Consultando…",
    empty: "No hay comentarios visibles en esta página.",
    error: "No se pudo consultar la información o ya no está disponible.",
    author: "Autor",
    revision: "Revisión",
    created: "Creado",
    updated: "Actualizado",
    text: "Comentario",
    create: "Agregar comentario",
    edit: "Editar si eres autor",
    delete: "Eliminar si eres autor",
    review: "Revisar",
    confirm: "Confirmar",
    back: "Volver",
    warning:
      "Confirma esta acción. El servidor comprobará el acceso y la autoría.",
    deleteWarning:
      "¿Eliminar este comentario? El servidor comprobará que eres su autor.",
    invalid: "Revisa el comentario.",
    unavailable:
      "No se pudo confirmar el cambio. La cita o el servicio pueden no estar disponibles.",
    conflict:
      "La cita o el comentario cambió, o ya no tienes acceso. Consulta de nuevo.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma operación.",
    retry: "Reintentar la misma operación",
    noKey: "No se puede generar una clave segura en este dispositivo.",
    success: "Cambio confirmado. Consulta de nuevo los comentarios.",
    locked: "El contenido queda bloqueado hasta confirmar el resultado.",
  },
  "en-US": {
    title: "Comments",
    load: "Load comments",
    more: "Load more",
    loading: "Loading…",
    empty: "There are no visible comments on this page.",
    error: "Could not load the information or it is no longer available.",
    author: "Author",
    revision: "Revision",
    created: "Created",
    updated: "Updated",
    text: "Comment",
    create: "Add comment",
    edit: "Edit if you are the author",
    delete: "Delete if you are the author",
    review: "Review",
    confirm: "Confirm",
    back: "Back",
    warning:
      "Confirm this action. The server will check access and authorship.",
    deleteWarning:
      "Delete this comment? The server will check that you are its author.",
    invalid: "Check the comment.",
    unavailable:
      "The change could not be confirmed. The appointment or service may be unavailable.",
    conflict:
      "The appointment or comment changed, or access is no longer available. Load it again.",
    uncertain: "The result could not be confirmed. Retry the same operation.",
    retry: "Retry the same operation",
    noKey: "This device cannot generate a secure request key.",
    success: "Change confirmed. Load the comments again.",
    locked: "The content stays locked until the result is confirmed.",
  },
} as const;
