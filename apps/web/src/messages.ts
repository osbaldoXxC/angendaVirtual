export const messages = {
  "es-MX": {
    app: "Agenda", welcome: "Tu agenda, en orden", intro: "Inicia sesión para consultar tu información.",
    email: "Correo electrónico", password: "Contraseña", signIn: "Iniciar sesión", signingIn: "Iniciando sesión…",
    verification: "Verifica tu acceso", verificationHint: "Si los datos son correctos, recibirás un código por correo.",
    code: "Código de acceso", verify: "Verificar código", verifying: "Verificando…", resend: "Reenviar código",
    resent: "Si corresponde, enviamos otro código.", back: "Volver", error: "No fue posible completar la acción. Inténtalo de nuevo.",
    offline: "No se pudo conectar. Conéctate para consultar tu agenda.", invalid: "Revisa tus datos e inténtalo de nuevo.",
    sessionsTitle: "Elige una sesión para cerrar", sessionsHint: "Al continuar se cerrará la sesión que selecciones.",
    chooseSession: "Selecciona una sesión", sessionFallback: "Dispositivo sin nombre", continue: "Continuar",
    checking: "Comprobando sesión…", agenda: "Agenda", signOut: "Cerrar sesión", signOutUnconfirmed: "No se pudo confirmar el cierre de sesión en el servidor.",
    sessionExpired: "Tu sesión ya no está disponible. Inicia sesión de nuevo.",
    calendar: "Calendario", today: "Hoy", previousMonth: "Mes anterior", nextMonth: "Mes siguiente",
    partial: "El calendario muestra las fechas de inicio de las citas cargadas. Consulta el detalle para conocer su estado.", listTitle: "Citas cargadas", loadMore: "Cargar más", noAppointments: "No hay citas en esta página.", listError: "No se pudo cargar la agenda.", loadingList: "Cargando agenda…", detail: "Consultar una cita", identifier: "Identificador de la cita",
    search: "Consultar", searching: "Consultando…", noAccess: "No se encontró una cita disponible para esta cuenta.",
    start: "Inicio", end: "Fin", noEnd: "Sin hora de fin", reason: "Motivo", place: "Lugar", address: "Dirección",
    cancelled: "Cancelada", completed: "Realizada", assignmentComplete: "Asignación confirmada. Consulta el detalle actualizado.", language: "Idioma", theme: "Tema", system: "Automático", light: "Claro", dark: "Oscuro",
    sessionProtected: "Tu sesión se verifica al volver a esta página.",
  },
  "en-US": {
    app: "Agenda", welcome: "Your agenda, in order", intro: "Sign in to view your information.",
    email: "Email address", password: "Password", signIn: "Sign in", signingIn: "Signing in…",
    verification: "Verify your sign-in", verificationHint: "If your details are correct, you will receive a code by email.",
    code: "Sign-in code", verify: "Verify code", verifying: "Verifying…", resend: "Resend code",
    resent: "If applicable, another code has been sent.", back: "Back", error: "The action could not be completed. Please try again.",
    offline: "Could not connect. Connect to view your agenda.", invalid: "Check your details and try again.",
    sessionsTitle: "Choose a session to close", sessionsHint: "The selected session will be closed when you continue.",
    chooseSession: "Select a session", sessionFallback: "Unnamed device", continue: "Continue",
    checking: "Checking session…", agenda: "Agenda", signOut: "Sign out", signOutUnconfirmed: "Could not confirm sign-out on the server.",
    sessionExpired: "Your session is no longer available. Sign in again.",
    calendar: "Calendar", today: "Today", previousMonth: "Previous month", nextMonth: "Next month",
    partial: "The calendar shows the start dates of loaded appointments. Open the details to see their status.", listTitle: "Loaded appointments", loadMore: "Load more", noAppointments: "There are no appointments on this page.", listError: "Could not load your agenda.", loadingList: "Loading agenda…", detail: "Find an appointment", identifier: "Appointment identifier",
    search: "Find", searching: "Loading…", noAccess: "No appointment is available for this account.",
    start: "Start", end: "End", noEnd: "No end time", reason: "Reason", place: "Place", address: "Address",
    cancelled: "Cancelled", completed: "Completed", assignmentComplete: "Assignment confirmed. Open the updated details.", language: "Language", theme: "Theme", system: "System", light: "Light", dark: "Dark",
    sessionProtected: "Your session is checked when you return to this page.",
  },
} as const;

export type Locale = keyof typeof messages;
export type Messages = { [K in keyof typeof messages["es-MX"]]: string };





