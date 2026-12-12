export const strings = {
  "es-MX": { app: "Agenda", unlock: "Desbloquear", locked: "La aplicación está bloqueada.",
    unlockFailed: "No fue posible desbloquear el dispositivo.", email: "Correo electrónico", password: "Contraseña", signIn: "Iniciar sesión", registrationOpen: "Crear cuenta", registrationComplete: "Cuenta creada. Inicia sesión para continuar.", registrationUncertain: "Una solicitud de registro quedó sin confirmar. Consulta tu correo o intenta iniciar sesión.",
    verifyTitle: "Verifica tu acceso", hint: "Si los datos son correctos, recibirás un código por correo.", code: "Código de acceso", verify: "Verificar",
    choose: "Elige una sesión para cerrar", unnamed: "Dispositivo sin nombre", back: "Volver", continue: "Continuar",
    busy: "Procesando…", error: "No fue posible completar la acción.", offline: "Conéctate para consultar tu agenda.",
    agenda: "Agenda", partial: "El calendario muestra las fechas de inicio de las citas cargadas. Consulta el detalle para conocer su estado.", listTitle: "Citas cargadas", loadMore: "Cargar más", noAppointments: "No hay citas en esta página.", listError: "No se pudo cargar la agenda.", loadingList: "Cargando agenda…", detail: "Consultar una cita", id: "Identificador de la cita",
    search: "Consultar", notFound: "No se encontró una cita disponible para esta cuenta.", start: "Inicio", end: "Fin", noEnd: "Sin hora de fin",
    reason: "Motivo", place: "Lugar", cancelled: "Cancelada", completed: "Realizada", assignmentComplete: "Asignación confirmada. Consulta el detalle actualizado.", signOut: "Cerrar sesión", previous: "Mes anterior", next: "Mes siguiente",
    logoutUnknown: "No se pudo confirmar el cierre de sesión en el servidor.", cleanup: "No se pudo completar la limpieza local. Inténtalo de nuevo.", retryCleanup: "Reintentar limpieza", config: "La conexión aún no está configurada.", language: "Idioma" },
  "en-US": { app: "Agenda", unlock: "Unlock", locked: "The app is locked.",
    unlockFailed: "Could not unlock the device.", email: "Email address", password: "Password", signIn: "Sign in", registrationOpen: "Create account", registrationComplete: "Account created. Sign in to continue.", registrationUncertain: "A registration request was not confirmed. Check your email or try signing in.",
    verifyTitle: "Verify your sign-in", hint: "If your details are correct, you will receive a code by email.", code: "Sign-in code", verify: "Verify",
    choose: "Choose a session to close", unnamed: "Unnamed device", back: "Back", continue: "Continue",
    busy: "Processing…", error: "The action could not be completed.", offline: "Connect to view your agenda.",
    agenda: "Agenda", partial: "The calendar shows the start dates of loaded appointments. Open the details to see their status.", listTitle: "Loaded appointments", loadMore: "Load more", noAppointments: "There are no appointments on this page.", listError: "Could not load your agenda.", loadingList: "Loading agenda…", detail: "Find an appointment", id: "Appointment identifier",
    search: "Find", notFound: "No appointment is available for this account.", start: "Start", end: "End", noEnd: "No end time",
    reason: "Reason", place: "Place", cancelled: "Cancelled", completed: "Completed", assignmentComplete: "Assignment confirmed. Open the updated details.", signOut: "Sign out", previous: "Previous month", next: "Next month",
    logoutUnknown: "Could not confirm sign-out on the server.", cleanup: "Local cleanup did not finish. Please try again.", retryCleanup: "Retry cleanup", config: "The connection is not configured yet.", language: "Language" },
} as const;
export type Locale = keyof typeof strings;







