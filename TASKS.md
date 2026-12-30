# Tablero de tareas

### W02-UX · Optimización de arranque y escala de Ari

2026-12-28 · Windows y Edge · cbab286. PASS en pnpm verify (tipos, lint, Vitest 8762 aprobadas y 37 omitidas, Node 43/43) y pnpm format:check en worktree de tester validacion_cinco. PASS en compilación web y tsc estricto de entrada ES2024. Paquete principal 659399 → 393468 bytes y React separado 221715 bytes. Total de módulos JS de Rollup 931332 → 878811 bytes. Escala de Ari estable en cinco ventanas. AP1073, AP1074, AP1077 y cobertura PARTIAL. Sin CI remota ni publicación.

VERIFICADO LOCAL · 94edd19 · Codex. Mismo lease local. Archivos permitidos TASKS.md, apps/web/vite.config.ts, apps/web/src/{AgendaApp.tsx,startup.css,ui-primitives.css,interface-scale.css}, apps/web/tests/{startup,compact-agenda}.test.cjs y docs/backend/ARI-PETICIONES.md (inventario único solicitado). Medición, separación de dependencias, exclusión de herramientas pendientes en el build público, escala estable y pruebas de navegación persistente. Sin publicación ni nuevas dependencias.

### W02-UX · Parche de agenda y contratos web

2026-12-28 · Windows, Edge y PostgreSQL sintético. AP1073–AP1077 y cobertura agregada PARTIAL. Subáreas aisladas de implementación (citas, horarios, visual), inventario (acceso, agendaapi, equipoapi, ariapi) y campaña consolidada (tester validacion_cinco). Codex integró y verificó el parche. Sin telemetría de consumo por modelo.
- PASS en 1f57979 aislado con VITEST_MAX_WORKERS=4 pnpm verify (tipos y lint, 8752 Vitest aprobadas, 37 omitidas y 43/43 Node). PASS pnpm format:check, pnpm --dir apps/web build y pruebas dirigidas de nlu-conversation y assistant-history (4/4). Comprobación de F5, aislamiento de caché, reutilización de secciones, apariencia y solicitudes.
- PASS en la demo con pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/appointment-colors.integration.test.ts apps/backend/tests/collaboration-rpo.integration.test.ts --no-file-parallelism (38/38). Altas sin dirección, borrador, preferencias y aprobación de horario con conflicto, versión obsoleta y revocación.
- Inventario local 184dc90 en docs/backend/WEB-API.md y cuatro anexos. Ejemplos de JSON revisados sintácticamente. Sin envío real de correo, CI remota, PR ni publicación. Pendientes los gates de integración y publicación.

- PASS en la rama compartida con código 3569bd0, pnpm verify (tipos, lint, 8762 Vitest aprobadas, 37 omitidas y 43/43 Node y Edge), pnpm format:check, compilación web y tsc estricto de src/main.tsx con ES2024. Advertencias de framer-motion, import.meta en pruebas IIFE y paquete principal de 659 kB. Las eliminaciones preparadas de propuestas son ajenas al parche.

VERIFICADO LOCAL · base 1412e73 · Codex. Alcance local del lease W02-UX. Archivos permitidos según subárea, solo archivos afectados por estas funciones en las rutas indicadas, sin publicación.
- Documentación de peticiones activas en docs/backend/WEB-{ACCESO,AGENDA,EQUIPO,ARI,API}.md, TASKS.md. Lectura y redacción en paralelo con aislamiento por documento.
- Ajuste coherente de ubicación en apps/backend/src/{civil-series-drafts,civil-series-inspection,civil-series-operations}.ts para plantillas del formulario sin hora y pruebas relacionadas.
- Citas opcionales y validaciones en apps/web/src/{AppointmentEditor,DelegatedCreate,CivilAppointments,CivilEdit,HistoricalCorrection,AgendaApp,CalendarViews,SharedAgenda,NluCreationDraft}.tsx, apps/web/src/{editor-messages,messages}.ts, apps/backend/src/{timed-appointment*,civil-appointment*,delegated-*,historical-correction*,civil-historical-correction*,nlu-*}.ts, apps/backend/prisma/migrations/20261228000200_optional_location/migration.sql bajo autorización.
- Ajuste de tipado de la comparación de horario en apps/web/src/AppointmentRevisions.tsx. Solicitudes de horario con aprobación en apps/backend/src/{approval-*,appointment-change-requests*,change-request-patch,collaboration-queries,internal-notifications*}.ts y apps/web/src/{Collaboration,CollaborationLists,ApproveChangeRequest,SharedAgenda,NotificationInbox,ChangeSchedule}.tsx y apps/web/src/collaboration*-messages.ts.
- Preferencias, precarga y caché en apps/web/src/{Appearance,AgendaApp,CalendarViews,UserProfile,ReminderPreferences,NotificationInbox,Collaboration,CollaborationLists,SessionManager}.tsx, apps/web/src/{appointment-colors,bootstrap,main,sections,http,agenda-cache,preload-data}.ts*, apps/backend/src/{appointment-colors*,timed-appointment*,civil-appointment*,agenda-cache*}.ts. Pruebas afectadas bajo apps/{web,backend}/tests/ para estas áreas. Usuario autoriza caché IndexedDB cifrada para citas por cuenta y sesión con revalidación y purga, migraciones y pruebas solo en demo. Se incluyen apps/backend/src/{session-http,owned-agenda-http,owned-appointment-search-http}.ts para clave efímera y validadores, apps/backend/prisma/migrations/20261228000300_visual_preferences/migration.sql y apps/web/src/{useCivilCalendar,useTimedCalendar}.ts. Equipo aislado por subárea y worktree: citas, horarios, visual, acceso, agendaapi, equipoapi y ariapi. Sin incorporar dependencias.


### W02-AUTH-RESET · Recuperación web por correo

VERIFICADO LOCAL · Codex · 2026-12-28 · base b1fa653 · A04/W02. Ticket local dedicado en W02. Conservar verificación en dispositivos nuevos, registro, aprobación y reautenticación. Incorporar restablecimiento por código nuevo solicitado expresamente, sin otorgar sesión. Archivos permitidos: TASKS.md, apps/backend/src/{email-password-reset,connected-application,identity-admission,recovery-http,resend-identity-mail}.ts, apps/backend/prisma/schema.prisma, apps/backend/prisma/migrations/20261228000100_email_password_reset/migration.sql, apps/backend/tests/email-password-reset.integration.test.ts, apps/web/src/{AgendaApp,PasswordReset}.tsx, apps/web/tests/password-reset.test.cjs, docs/backend/CODIGO-CORREO-Y-RECUPERACION.md y, solo con autorización de activación, el lanzador local agenda-w02-ux-307584751/agenda-24h.cjs. Sin publicación.

Evidencia en Windows sobre f8707a2 · AP109/AP1131 PARTIAL. PASS pnpm verify (typecheck, lint, Vitest 8744 aprobadas y 37 omitidas, Node/Edge 42 aprobadas). PASS pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/email-password-reset.integration.test.ts (1/1 en PostgreSQL sintético). PASS Prisma validate, generate y migración aislada con registro mediante migrate resolve. API locales 8446/8447 con OPTIONS 204 y solicitud genérica 202. Tester validacion_cinco para regresión independiente en feature/W02-UX-reset-pruebas, PASS pnpm format:check, pnpm --dir apps/web build y node --test --test-concurrency=1 apps/web/tests/password-reset.test.cjs apps/web/tests/verified-device.test.cjs (2/2). Avisos de framer-motion, tamaño de chunk e import.meta en IIFE. Cobertura agregada PARTIAL. Sin envío externo ni prueba de entrega en bandeja, sin CI, PR ni publicación.

### W02-UX · Flujo de agenda compartida

VERIFICADO LOCAL · Codex · base 691e107 · A06/W02. El usuario autoriza corregir propietario y asistente, reingreso solo por nueva invitación aceptada, demostración local con códigos sin correo externo y reinicio de sus API. Rutas permitidas: TASKS.md, apps/backend/src/{assistant-invitations,assistant-link-revocation,collaboration-mutation}.ts, apps/backend/tests/shared-flow.integration.test.ts, apps/web/src/{AppointmentEditor,AppointmentPrivacyDialog,DelegatedCreate,Collaboration}.tsx, apps/web/tests/{coverage-web-delegated.test.tsx,team-flow.test.cjs}, docs/backend/AUTORIZACIONES-API.md y lanzador local temporal agenda-w02-ux-307584751/agenda-24h.cjs. El usuario indica su .env local ignorado en angenda vitual para configurar RESEND_API_KEY y el remitente de prueba de Resend, sin envíos. Sin publicación ni cambios de permisos, esquema o configuración de seguridad.

2026-12-28 · Windows, Edge y PostgreSQL sintético · 7d39d97 y 0445b66 · AP1059–1082 y cobertura agregada PARTIAL. Codex principal ejecutó `pnpm verify` PASS (tipos, lint, 8744 Vitest aprobadas, 37 omitidas y 41 Node/Edge aprobadas), `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/shared-flow.integration.test.ts` PASS 1/1 con dos cuentas, proveedores locales de prueba, cambios, acuse, finalización parcial, revocación y reingreso. Tester Luna en rama aislada ejecutó build web PASS (avisos Motion y paquete >500 kB), Vitest de creación delegada y colaboración PASS 191/191. Formato inicial FAIL en una prueba, tras reformatear `pnpm format:check` PASS y Vitest delegado PASS 40/40. Demo local reiniciada, OPTIONS de invitaciones y aprobación 204. Sin validación de entrega externa, recorrido manual de ventanas de códigos, CI, PR ni publicación.

### W02-UX · Correcciones de la auditoría de perfil y equipo

VERIFICADO LOCAL · Codex · base e69b465 · AP1059–1082. Alcance local autorizado para los cinco hallazgos. Rutas permitidas: TASKS.md, apps/web/src/{AgendaApp,Collaboration,UserProfile}.tsx, apps/web/tests/profile.test.cjs. Sin cambios de API ni permisos.

2026-12-27 · Windows y Edge · cf8004d · AP1059–1082 y cobertura agregada PARTIAL. Codex principal ejecutó `pnpm verify` PASS (tipos, lint, Vitest 8744 aprobadas y 37 omitidas, Node/Edge 41 aprobadas). Tester Luna en rama aislada ejecutó `pnpm format:check`, `pnpm --dir apps/web build` y `node --test --test-concurrency=1 apps/web/tests/profile.test.cjs apps/web/tests/team-flow.test.cjs` PASS 2/2. Advertencias de Motion y paquete >500 kB. Regresión con respuestas controladas para revocación al volver, guardado demorado, borrador con foto, usuario ocupado y pegado con arroba. Sin prueba simultánea entre dos usuarios reales, CI, PR ni publicación.

### W02-UX · Perfil y usuario único

VERIFICADO LOCAL · Activación pendiente · Codex · base 6b2bdea. Usuario autoriza ampliar la reserva local W02 de schema, migraciones y application-http, añadir sharp y probar en demostración sintética. Usuario único con acceso por correo sin cambios. Solo persona titular o vínculos activos. Rutas permitidas: TASKS.md, pnpm-lock.yaml, apps/backend/package.json, apps/backend/prisma/schema.prisma, apps/backend/prisma/migrations/20261227000200_user_profiles/migration.sql, apps/backend/src/{application-http,user-profile,collaboration-queries,team-directory,appointment-privacy,assignment-acknowledgments}.ts, apps/backend/tests/{user-profile.test,user-profile.integration.test}.ts, apps/web/src/{AgendaApp.tsx,view-position.ts,UserProfile.tsx,profile.css,CollaborationLists.tsx,profile-image.ts}, apps/web/tests/profile.test.cjs, docs/backend/W02-PERFILES.md. Sin despliegue ni publicación.

2026-12-27 · Windows, Edge, PostgreSQL de demostración · 2001faa · AP1059–1082 y cobertura PARTIAL. Codex principal ejecutó `pnpm verify` PASS (8744 Vitest aprobadas, 37 omitidas, 41 Node/Edge aprobadas) y `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/user-profile.integration.test.ts` PASS (1). Migración de perfil aplicada de forma aislada. Registro anterior de appointment_viewers pendiente de conciliación en el laboratorio. Tester Luna en rama aislada verificó `pnpm format:check`, `pnpm --dir apps/web build` y `node --test apps/web/tests/profile.test.cjs` PASS. Avisos de Motion y paquete principal de 664.08 kB. Sin CI, PR ni publicación. La API de demostración seguía devolviendo 404 en la comprobación previa a reiniciar.

### W02-UX · Verificación de navegación y tema

2026-12-27 · Windows, Edge · código ce95631 · AP180–184 y AP1059–1082 PARTIAL. Codex principal ejecutó `pnpm verify` (VITEST_MAX_WORKERS=4) PASS con tipos, lint, 8742 Vitest aprobadas, 37 omitidas y 40 Node/Edge aprobadas. Se corrigió la revalidación ante cambio de sesión y se sincronizó la comprobación de responsables con la llegada del detalle. Tester Luna verificó `pnpm format:check` y `pnpm --dir apps/web build` PASS en worktree aislado (avisos Motion y paquete principal 657.74 kB). Edge verificó selección y borrado de cookie de tema, ausencia de esqueletos en cuatro vistas, navegación interna sin remontar Equipo y recuperación de mes tras bloqueo y validación de la misma sesión. La cookie pública __Host-agenda-theme dura hasta 365 días, Secure y SameSite Strict, sin datos de cuenta. Datos privados purgados al ocultar y revalidados al volver. Sin CI, cobertura agregada, PR ni publicación.

### W02-UX · Navegación estable, tema y carga por sección

IN_PROGRESS · Codex · base 846e7c2. Petición expresa para suprimir esqueletos fuera de Agenda, conservar vistas internas y mantener la preferencia claro/oscuro en cookie web accesible exclusiva de presentación. Excepción autorizada solo para ese valor público. Conservar sesión HttpOnly, revalidación y purga privada al ocultar. Alcance: TASKS.md, apps/web/src/{AgendaApp.tsx,LoadingSkeleton.tsx,theme-preference.ts,bootstrap.ts,WorkspaceNavigation.tsx,CalendarViews.tsx,NotificationInbox.tsx,Collaboration.tsx,ReminderPreferences.tsx,view-position.ts}, apps/web/tests/{loading-skeleton,appearance,startup,calendar-navigation}.test.cjs.

### W02-UX · Evidencia de precaché y tiempo mínimo

Windows, Edge, 2026-12-27 · código ef03548 · AP180–184 y AP1059–1082 PARTIAL. Codex verificó `pnpm verify` con VITEST_MAX_WORKERS=4 PASS tras un timeout en apariencia durante la primera ejecución. Tipos, lint, 8742 Vitest aprobadas, 37 omitidas y 40 Node/Edge aprobadas. Arranque único al menos 2000 ms, sesión lenta pendiente a 2100 ms, recarga rápida sin pantalla y sin skeleton de sesión. Prueba de dos navegaciones con Edge y servidor Vite aislado, Ari WebP 36130 bytes, PerformanceResourceTiming.transferSize 36430 y 0 respectivamente. Caché HTTP de imágenes versionadas solo configurada para Vite local y preview. Tester Luna en 9de1a69 verificó `pnpm format:check`, `node scripts/generate-design-tokens.mjs --check` y build PASS. Prettier de los dos archivos finales y `pnpm --dir apps/web build` PASS. Persisten advertencias de Motion y chunk principal de 657.17 kB. CI y cobertura agregada no ejecutadas. Sin publicación.

### W02-UX · Tiempo de la pantalla inicial

IN_PROGRESS · Codex · base 9de1a69. Requisito del propietario de mostrar al menos dos segundos cada pantalla de espera visible y prolongarla hasta completar el arranque esencial. Mantener la recarga rápida sin pantalla. Alcance: TASKS.md, apps/web/src/bootstrap.ts, apps/web/tests/startup.test.cjs.

### W02-UX · Una sola espera de sesión y precaché pública

IN_PROGRESS · Codex · base b363169. Evitar doble pantalla en arranque y revalidación, derivar WebP compacto solo web, precargar sin bloquear, entregar únicamente recursos públicos versionados con caché HTTP. Alcance: TASKS.md, scripts/generate-design-tokens.mjs, apps/web/public/ari-compact.webp, apps/web/vite.config.ts, apps/web/src/{AgendaApp.tsx,main.tsx,startup.css,bootstrap.ts,preload.worker.ts,brand-assets.ts}, apps/web/tests/{startup,appearance,ari-login,assistant-chat,loading-skeleton}.test.cjs. Sin cambios de TLS, cookies, permisos ni almacenamiento privado.

### W02-UX · Validación local de escala, navegación, caché e inicio

2026-12-27 · Windows y Edge · feature/W02-UX-equipo · código 8dfff3c. Codex (principal) y tester Luna (formato, compilación y regresión en worktree aislado). AP180–184 y AP1059–1082 PARTIAL. `VITEST_MAX_WORKERS=4 pnpm verify` PASS (tipos, lint, 8742 Vitest aprobadas, 37 omitidas y 40 Node/Edge aprobadas). `pnpm format:check` y `pnpm --dir apps/web build` PASS. Avisos de Motion y paquete principal >500 kB. `node --test --test-concurrency=1 apps/web/tests/appearance.test.cjs apps/web/tests/loading-skeleton.test.cjs apps/web/tests/startup.test.cjs` agotó 6 s en la prueba de carga del tester mientras corría verify. Repetición aislada PASS 3/3 sin cambiar límites. Verificados paridad de temas, preparación oculta sin consultas privadas, recarga selectiva, movimiento reducido, agenda incremental, cambio de intervalo sin vacío transitorio, retirada tras 403 y buzón sin filas ficticias. Caché web solo en memoria de sesión, sin persistencia tras F5. Cobertura agregada y CI no ejecutadas. Sin PR ni publicación.

### W02-UX · Pantalla inicial

IN_PROGRESS · Codex · base 7b43fdd. Rediseñar la primera carga con los recursos existentes de Ari, manteniendo reintento, movimiento reducido y recarga selectiva. Alcance: TASKS.md, apps/web/index.html, apps/web/src/startup.css, apps/web/src/bootstrap.ts, apps/web/src/preload.worker.ts, apps/web/tests/startup.test.cjs.

### W02-UX · Actualización incremental

IN_PROGRESS · Codex · base df144d4. Caché en RAM del intervalo visible por sesión, revalidación de las citas, estados de carga por fila y buzón sin filas ficticias. Alcance: TASKS.md, apps/web/src/AgendaApp.tsx, apps/web/src/CalendarViews.tsx, apps/web/src/useTimedCalendar.ts, apps/web/src/useCivilCalendar.ts, apps/web/src/NotificationInbox.tsx, apps/web/src/loading.css, apps/web/tests/loading-skeleton.test.cjs. Sin persistencia privada en disco ni cambios de permisos.

### W02-UX · Preparar vistas antes de navegar

IN_PROGRESS · Codex · base 5571f28. Petición del propietario para preparar en segundo plano las vistas principales y reducir saltos al cambiar de pestaña. Alcance: `apps/web/src/AgendaApp.tsx`, `apps/web/src/sections.ts`, `apps/web/src/bootstrap.ts`, `apps/web/tests/startup.test.cjs`, `TASKS.md`. React Activity sobre las dependencias existentes. La preparación oculta no debe activar solicitudes privadas, reproducción ni grabación. No se almacenan datos privados en disco.

### W02-UX · Escala de la interfaz web

IN_PROGRESS · Codex · base 0a55351 · mismo lease. Aumentar textos y controles en toda la interfaz con paridad entre temas, sin cambiar datos ni permisos. Rutas permitidas: TASKS.md, apps/web/src/workspace-design.css, apps/web/src/ui-primitives.css, apps/web/src/calendar-design.css, apps/web/src/appointment-form.css, apps/web/src/assistant-design.css, apps/web/src/startup.css, apps/web/src/appearance.css, apps/web/src/WorkspaceNavigation.tsx, apps/web/tests/appearance.test.cjs. Pruebas de medidas y reflujo en Edge. Evidencia parcial AP1059–1082.

### W02-UX · Arranque y temas

IN_PROGRESS · Codex · base 02ca1e1 · mismo lease. Petición del propietario. Igualar geometría y tipografía en ambos temas, preparar recursos públicos al iniciar en segundo plano y limitar trabajo tras F5 manteniendo la navegación interna y la validación de sesión. Sin cambios de contratos, permisos ni dependencias. Archivos permitidos en `apps/web/index.html`, `apps/web/src/{bootstrap.ts,preload.worker.ts,sections.ts,startup.css,main.tsx,AgendaApp.tsx,CalendarViews.tsx,appearance.css,appointment-colors.ts}`, `apps/web/tests/{appearance,startup}.test.cjs`, `apps/web/tests/coverage-web-entry.test.tsx` y `TASKS.md`. Evidencia visual parcial AP180–184 y AP1059–1082.

**Validación de arranque y temas** · Windows y Edge, b25d052. Codex ejecutó `pnpm verify` PASS con 8 742 Vitest, 37 omitidas y 40 Node/Edge aprobadas. El tester Luna verificó en otro directorio limpio `pnpm format:check`, `pnpm --dir apps/web build` y `node --test --test-concurrency=1 apps/web/tests/appearance.test.cjs apps/web/tests/startup.test.cjs` PASS. Vite advierte sobre directivas de Motion y el paquete principal de 655 kB.

La prueba con datos ficticios comprueba precarga pública en Worker, sesión y navegación interna, conservación del menú y una sola consulta de rango al volver. Al recargar Avisos solo se consultaron sesión y notificaciones. La interfaz limita la espera de recursos opcionales a seis segundos tras cargar el módulo principal. Los colores cambian sin alterar las medidas ni los estilos de texto comprobados de la agenda en claro y oscuro. No se acredita cobertura global ni cierre integral de los AP. Sin CI, PR ni publicación.

### W02-UX · Colores por cuenta

IN_PROGRESS · Codex · base 582ee9b. Por autorización expresa se traslada de W01-COMPACTA a W02-UX la reserva local de schema.prisma, migrations y application-http.ts para integrar exclusivamente colores. W01 intacta, sin publicación ni cambios de leases remotos. Archivos permitidos: apps/backend/prisma/schema.prisma, apps/backend/prisma/migrations/20261227000100_appointment_colors/migration.sql, apps/backend/src/application-http.ts, apps/backend/src/appointment-colors.ts, apps/backend/tests/appointment-colors.integration.test.ts, apps/web/src/Appearance.tsx, apps/web/src/appointment-colors.ts, apps/web/src/http.ts, apps/web/src/AgendaApp.tsx, apps/web/tests/appearance.test.cjs, docs/backend/AUTORIZACIONES-API.md y TASKS.md. Solo PostgreSQL sintético.

### W02-UX · Esqueletos de carga web

IN_PROGRESS · Codex · base 3c2a8d0 · mismo lease. Alcance solicitado para la web completa, estados de carga de contenido. Sin tocar W01, API ni dependencias. Rutas permitidas en `apps/web/src/{AgendaApp,AppointmentEditor,AppointmentEvents,AppointmentPrivacyDialog,AppointmentRevisions,AppointmentSearch,AriLearningControls,AssignResponsible,AssigneeFilter,AssignmentPanel,AssignmentReminderConfirmations,Availability,CalendarViews,Categories,CategoryFilter,ChatHistory,CivilAppointments,CivilAvailability,CivilCalendarDetail,CivilCompletionHistory,CivilDeleted,CivilEdit,CollaborationLists,Comments,CreateCategorySelector,CustomModalities,CustomModalityHistory,CustomModalitySelector,DateRangeSearch,DeletedAppointments,HistoricalCorrection,HistoricalCorrectionHistory,InitialReminders,LoadingSkeleton,MyReminders,NluConversation,NotificationInbox,PrivatizeAppointment,RecoveryCodes,RecurrencePreview,ReminderDialog,ReminderHistory,ReminderPanel,ReminderPreferences,SavedSeriesDrafts,SelectAssignedForRequest,SeriesProjection,SessionManager,SharedAgenda,SharedCivilDetail}.tsx`, `apps/web/src/loading.css`, `apps/web/tests/loading-skeleton.test.cjs` y `TASKS.md`. Evidencia parcial visual de AP1059–1082 con Edge, ambos temas y reducción de movimiento.

**Evidencia local de esqueletos y colores** · 8ebe4e4, Windows, Edge y PostgreSQL 18.7 sintético. Codex ejecutó `pnpm verify` PASS (8 742 Vitest, 37 omitidas, 39 Node/Edge aprobadas), Prisma validate y migraciones en base aislada PASS. En la ejecución simultánea dos pruebas de entrega superaron 5 s. Sin ajustar tiempos, la repetición dirigida pasó 14/14 y `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs` sin concurrencia con otras suites pasó 294, con 7 omitidas. El agente tester Luna validó por separado formato, compilación y las pruebas appearance y loading-skeleton. Advertencias de tamaño del paquete y directivas del empaquetador.

Se verificaron recarga, vuelta al grupo, fallo de guardado, aislamiento por cuenta, cargas demoradas, error y movimiento reducido a 320 px. Evidencia parcial AP180–184 y AP1059–1082. Cobertura agregada, CI, PR y publicación no ejecutadas. No se modificó el directorio W01.

### W02-UX · Corrección de color individual

Verificado localmente · Codex · base 38225b8 · mismo lease. Evitar duplicación de Responsables al cambiar el color. Archivos permitidos en este ajuste: `apps/web/src/AgendaApp.tsx`, `apps/web/tests/appearance.test.cjs` y `TASKS.md`.

Edge en Windows reprodujo dos paneles antes del cambio. Tras separar las claves de React, tres cambios de color y la restauración conservan un panel y su consulta. `pnpm verify` PASS (8 742 Vitest, 37 omitidas y 38 Node/Edge aprobadas). Prettier dirigido PASS. Sin publicación.

### W02-UX · Continuación de Avisos

IN_PROGRESS · Codex · base 03a7442 · mismo lease y rama W02-UX. El propietario pide unificar recordatorios, simplificar notificaciones y enlazar las acciones autorizadas. Alcance web en `apps/web/src/{AgendaApp,WorkspaceNavigation,NotificationInbox,MyReminders,ReceivedReminders,SharedAgenda,Collaboration,CollaborationLists}.tsx` y `apps/web/src/workspace-design.css`. Proyección de títulos y horarios en `apps/backend/src/reminder-http.ts`, contrato en `docs/backend/AUTORIZACIONES-API.md`. Pruebas en `apps/web/tests/{assistant-chat,alerts-flow}.test.cjs`, `apps/web/tests/coverage-web-{app,inbox,reminders}.test.tsx`, `apps/web/tests/collaboration/{notification-inbox,accessibility}.test.tsx` y `apps/backend/tests/{coverage-backend-reads,reminder-pending.integration,i02-coverage.integration}.test.ts`. Seguimiento en TASKS.md. Sin cambios de permisos, entrega, almacenamiento ni dependencias.

**Validación local de Avisos** · Windows, Edge del sistema y PostgreSQL 18.7 aislado con datos ficticios. En 9ec37c4, `pnpm verify` PASS (8 742 Vitest, 37 omitidas y 38 Node/Edge aprobadas). `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs` PASS (293 aprobadas y 7 omitidas) tras exigir también título y hora en la comparación de I02. En 516fdbb, `pnpm format:check` y `pnpm --dir apps/web build` PASS con advertencia de tamaño del paquete principal. Prettier dirigido PASS para la prueba adicional en 9ec37c4.

Codex implementó y verificó la integración. El tester Luna reprodujo `node --test apps/web/tests/alerts-flow.test.cjs` y 132 pruebas Vitest de bandeja y recordatorios en 516fdbb. V8 PARTIAL para NotificationInbox, MyReminders y ReceivedReminders con 93.37 % líneas, 80.59 % funciones, 81.23 % ramas y 89.30 % sentencias. Evidencia parcial de interfaz AP1059–1082, sin acreditar el cierre integral. Lectura solo en RAM y envío externo desactivado. CI, PR y publicación no ejecutados. Se mantiene el lease.

### W02-UX · Agenda y Equipo

IN_PROGRESS · Implementación local verificada · Codex · Máquina A · base b6bf2e6 · lease W02-UX · 2026-12-27 22:12 UTC. Petición del propietario. Desarrollo local con autorización de ampliar las proyecciones y publicar únicamente el lease. Sin contratos congelados, dependencias nuevas ni cambios de permisos.

- Objetivo. Agendas compartidas y acciones desde cada cita, colaboradores con alias, bandejas por rol y comparación de propuestas. AP1089–1091, autorización vigente, accesibilidad y reflujo.
- Rutas web en `apps/web/src/` — AgendaApp.tsx, CalendarViews.tsx, Collaboration.tsx, CollaborationLists.tsx, SharedAgenda.tsx, SharedAcknowledge.tsx, AssignmentPanel.tsx, AssignResponsible.tsx, AppointmentPrivacyDialog.tsx, PrivatizeAppointment.tsx, ReassignmentProposal.tsx, SelectAssignedForRequest.tsx, ApproveChangeRequest.tsx, collaboration-messages.ts, collaboration-list-messages.ts, acknowledgment-messages.ts, assignment-messages.ts, shared-agenda-messages.ts y workspace-design.css.
- Backend en `apps/backend/src/` — collaboration-queries.ts, shared-agenda.ts, assigned-agenda.ts, assignment-acknowledgments.ts, appointment-privacy.ts y team-directory.ts. Contrato en `docs/backend/AUTORIZACIONES-API.md`. Seguimiento en `TASKS.md`.
- Pruebas en `apps/backend/tests/{owner-reminder-settings.integration,team-directory}.test.ts` y `apps/web/tests/{assistant-chat,compact-agenda,team-flow,calendar-navigation}.test.cjs`, `apps/web/tests/coverage-web-{app,approval,assigned,collaboration,decisions,links,panelassign,responsible,shared,visibility}.test.tsx` y `apps/web/tests/collaboration/{accessibility,actions}.test.tsx`.

**Validación local** · Windows, Edge del sistema y PostgreSQL 18.7 aislado, datos ficticios. Codex implementó y verificó el flujo. El agente tester (Luna) reprodujo el recorrido y midió la cobertura sobre d12ddc6 en su propia rama. Sin publicación, CI, PR ni fusión. Se conserva el lease hasta integración autorizada.

- `pnpm verify` PASS en a661613 con 8 741 pruebas Vitest aprobadas y 37 omitidas, más 37 pruebas Node y Edge aprobadas. La prueba de navegación mensual falló una vez en la base y pasó al repetirla, sin modificarla. `pnpm format:check` y `pnpm --dir apps/web build` PASS en d12ddc6. El único cambio posterior en código de prueba amplió `apps/web/tests/team-flow.test.cjs` y pasó Prettier y Edge a 320 y 1040 px.
- `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs` PASS en d12ddc6 con 293 pruebas y 7 omitidas. Se comprobó el filtrado de destinos por vínculo, asignación y audiencia en consultas compartidas y asignadas. La aprobación y los controles de versión siguen a cargo del servidor. No se acredita aquí el cierre integral de AP1089 a AP1091.
- Cobertura V8 PARTIAL en d12ddc6 con `pnpm exec vitest run` sobre las pruebas coverage-web-collaboration, coverage-web-links y coverage-web-shared con `--coverage` limitado a Collaboration, CollaborationLists y SharedAgenda. 299 pruebas aprobadas. Líneas 92.74%, funciones 80.61%, ramas 81%, sentencias 88.27%. No representa cobertura global. Axe, Safari y lectores de pantalla NO EJECUTADO en esta entrega.

### W01-COMPACTA · Configuración web y duración de recordatorios

Prueba local en Windows sobre `56b8e6b` con cambios sin confirmar. `pnpm verify` PASS con seis procesadores disponibles para la ejecución (8 738 pruebas Vitest, 37 omitidas y 35 pruebas web). Edge verificó la ocultación de Organización y su acceso en modo pendiente, la captura de 17 min, 1 h 25 min y 3 h, el rechazo de 60 min en modo combinado y la conservación de duraciones al guardar. Verificación visual en 320 y 390 px. Sin cambios en el backend ni despliegue en esta tarea.

**Pendiente de habilitar** — Organización (Modalidades y Categorías) queda detrás de `showPendingAgendaTools`. Mantener su gestión y los selectores existentes en las citas. El editor manual en milisegundos se conserva fuera del flujo habitual.

Alcance local en `apps/web/src/{AgendaApp.tsx,ReminderSlots.tsx,ReminderPreferences.tsx,ReminderDialog.tsx,workspace-design.css}` y `apps/web/tests/compact-agenda.test.cjs`. Los valores generales y las excepciones por cita mantienen el contrato actual.

### W01-COMPACTA · 2026-12-25 · permisos y recordatorios (local)

Verificación local sobre `56b8e6b` con cambios sin confirmar en Windows. `pnpm verify` PASS (8 738 pruebas Vitest, 37 omitidas y 35 pruebas web), Prettier en el alcance y compilación Vite PASS. Integración con `vitest run --config apps/backend/vitest.integration.config.mjs` en PostgreSQL sintético PASS (62 pruebas, una opcional de Redis omitida sin CLI). Se repitió la entrega simulada sin competencia de Edge tras un timeout. Flujo real local en Edge con dos citas y dos asistentes ficticios PASS para la selección individual, la vuelta a privada, los tres avisos, los valores predeterminados y la excepción individual. El envío de avisos sigue inactivo. CI y despliegue no ejecutados.

Excepción del propietario para cambios locales sin push. Congelación para el orquestador en `feature/w01-agenda-compacta` de `apps/backend/prisma/schema.prisma` y `migrations/20261225000200_appointment_viewers/**`. Alcance web en AgendaApp, visibilidad de citas, recordatorios, estilos y pruebas. Backend de audiencia, privacidad, consultas compartidas, comentarios, asignaciones, solicitudes, aprobaciones, avisos y sus pruebas. El agente de recordatorios trabaja aislado en `codex/w01-reminder-settings` sobre el servicio, router y pruebas de recordatorios propios. Integración y verificación local a cargo del orquestador en la rama de W01. Sin cambios a producción.

El plan maestro y las fichas correspondientes gobiernan alcance y dependencias. Asignar cada ticket a un solo agente, worktree y rama.

> **Regla de propiedad.** Un ticket está tomado si existe en `origin` la ref `refs/heads/lease/<ID>`. `Assignee/Machine` es informativo. Para consultar los leases, usa `git ls-remote --heads origin "refs/heads/lease/*"`. El lease de cada contrato compartido prevalece sobre el registro de auditoría de abajo.

Las 27 fichas enumeran 142 subtareas propuestas y definen una salida por módulo. Cada ticket del plan conserva ese criterio de salida y su lista de subtareas. Una división posterior requiere delimitar cada unidad, sus rutas editables y su aceptación.

T-001, T-002, T-003 y T-004 cubren aportes a A05-T, W01, S01 y A04, respectivamente. Los cierres de módulo siguen sujetos a sus criterios y dependencias.

**Orden vigente de osbaldoXxC en Máquina A, 2026-12-17.** Aplicar la [validación 100 % IA](AGENTS.md#validación-por-ia). Recorrer el tablero y reclamar solo los TODO elegibles sin lease mediante [orquesta](docs/gobierno/ORQUESTA.md). Conservar evidencia histórica de la [ratificación](docs/gobierno/RATIFICACION-2026-12-15.md) y las [firmas anteriores](docs/gobierno/PENDIENTES-POR-GATE.md), sin exigir una firma de validación para cerrar.

|Etapa|Criterio|
|---|---|
|Diseño|Identificar contrato y AP del corte. Una pregunta resuelta en la matriz no se vuelve a elevar.|
|Programación|Tras la orden, TODO con corte parcial permite trabajar solo en su unidad aislada con entradas estables o ficticias y lease propio. Para el resto, exigir dependencias completas.|
|Integración|La línea **Dependencias** de cada ticket se conserva para integrar el módulo. Exigir SHA, contratos y pruebas reproducibles en el entorno declarado. T-032 condiciona las escrituras protegidas.|
|Validación|El cierre local requiere evidencia revisada por IA, `pnpm verify` y CI verdes. Registrar AP, SHA, entorno, comando, resultados y límites. Las mediciones solo acreditan el entorno ejecutado.|
|Deuda operativa|I02 registra hardware físico, accesibilidad nativa no reproducida, ingreso TLS real, rendimiento ARM nativo, recuperación operativa y costo completo. I03 registra cualquier publicación, despliegue o retorno real. Usar emulador, tests y Terraform local para su validación de cierre.|
|Producción|Fuera de esta orden. El cierre simulado no habilita datos reales, gasto, apply, promoción a main ni despliegue.|

**Corte histórico de reservas.** El 16 de diciembre a las 01:59 UTC se observaron T-009, T-015 y T-029 con lease y PR en borrador. Se conserva su estado TODO en la base. Verificar titularidad y reanudar únicamente en la rama propia, sin duplicar PR. La nueva fase deberá volver a consultar origin. Las 15 filas con corte pasan de BLOCKED a TODO parcial. T-024, T-024b y T-031 esperan. T-032 se añade sin ejecutar. Total de 38 filas, 18 TODO, 0 IN_PROGRESS declarados en esta base, 4 BLOCKED y los mismos 16 DONE.

### Archivos y contratos

Conservar el permiso por archivo de T-006 a T-030 y la ampliación específica del paso 2 para T-012, T-014, T-015, T-016, T-018, T-020, T-025, T-026, T-028, T-029 y T-030. T-020 sigue cerrado. Aplicar L a cambios futuros necesarios dentro del módulo, documentando antes archivo concreto, motivo, pruebas y escritor único en la ficha del ticket. Las rutas de integración quedan fuera de un corte parcial hasta reunir sus dependencias. No ampliar a seguridad, contratos compartidos ni áreas ajenas por inferencia.

Serializar A05 antes de A07 en `owned-agenda-http.ts` y `timed-appointment-http.ts`, A05 antes de A05-T en `timed-appointment-service.ts`, A07 antes de W02 en `apps/web/src/http.ts` y ML08 antes de ML10 en `NluConversation.tsx`. Los leases formales se mantienen. Sin datos reales, AWS facturable, publicación ni cambios destructivos. El catálogo ML01 conserva su aprobación.

## Contratos compartidos congelados

| Archivo o ruta | Ticket responsable | Estado |
|---|---|---|
| `apps/backend/prisma/schema.prisma` | — | Sin ticket activo. Comprueba el lease remoto antes de adquirir el contrato. |
| `apps/backend/prisma/migrations/**` | — | Sin ticket activo. Comprueba el lease remoto antes de adquirir el contrato. |
| Tipos exportados en `packages/**` | — | Libre. Validar las rutas al delimitar los contratos de cada ticket. |
| `apps/backend/src/application-http.ts` | — | T-026 integrado. Comprobar el lease remoto antes de reclamar el contrato. |
| `apps/web/src/NluConversation.tsx` | — | T-028 integrado. Comprobar el lease remoto antes del siguiente escritor. |
| `apps/mobile/src/MobileApp.tsx`, `apps/mobile/src/offline/sqlcipher-candidate.ts` | — | Cierre T-018 integrado. Comprobar el lease remoto antes del siguiente escritor. |

Al adquirir el lease de un contrato compartido, registra el ID responsable para auditoría. Actualiza el registro al cerrar o devolver el ticket.

## TODO

Consultar también [la cola y las reservas por máquina](docs/gobierno/ORQUESTA.md). Antes de declarar la cola vacía, revisar los tickets reanudables en IN_PROGRESS y los hijos independientes. El responsable indicado para un hijo es su destino. El trabajo empieza al obtener su propio lease remoto.

## IN_PROGRESS

Registrar aquí el reclamo tras verificar el lease. Conservar los cambios de TASKS en commit separado. Publicar solo bajo G3 vigente.

## BLOCKED

## DONE

### T-030 — I02 — Integración y gates

- **ID:** T-030
- **Assignee/Machine:** A
- **Ficha de origen:** [I02](docs/gobierno/tareas/I02.md) · F06 · P0
- **Objetivo:** Consolidar la regresión integral, la cobertura, la accesibilidad, la seguridad y la evidencia operativa de los gates.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `coverage.config.mjs`, `vitest.full-coverage.config.mjs`, `experiments/coverage-*.mjs`, `experiments/coverage-*.d.mts`, `tests/coverage-aggregate.test.ts` (derivado de ficha I02).
- **Rutas ratificadas del módulo:** `infra/quality/k6/**`, `infra/quality/scans/**` y `docs/operacion/evidencias/I02/**`. Metodología, fixtures locales y reportes depurados. Sin cambios CI ni escaneos externos.
- **Dependencias:** T-029 (I01), T-014 (W02), T-016 (M02), T-018 (S02), T-028 (ML10)
- **Condiciones de la ficha:** Umbrales de rendimiento sustentados por evidencia reproducible, herramientas auditadas y restauración aislada. Registrar el riesgo y las condiciones no verificadas para un uso real.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12) Pruebas críticas locales PASS, las cuatro métricas agregadas >=80%, sin altos/críticos, accesibilidad reproducible, validación IA de ML06.04, carga sintética ARM64 y restauración aislada frente a RPO ≤ 1 h y RTO ≤ 8 h. Terraform local y modelo trazable frente a 18 USD/mes con impuestos y pruebas. Separar los resultados de laboratorio y registrar la deuda del entorno real.
- **Comando de verificación:** `pnpm verify` y `pnpm test:integration` con PostgreSQL aislado y ficticio.
- **Modelo sugerido:** GPT-6.2 Sol (high). GPT-6 Astra solo como apoyo de escalado para decisiones críticas.
- **Modelo asignado por el orquestador:** GPT-6.3 Astra (sesión activa).
- **Estado:** DONE · Cierre de la campaña de cobertura por instrucción del propietario. T-029, T-014, T-016, T-018 y T-028 integrados. Se conservan los gates independientes pendientes y la deuda operativa aceptada.
- **Reserva:** Por instrucción del propietario, B queda fuera de T-030. A (osbaldoXxC) retiró la reserva anterior comprobando el SHA 296c621a2c342dbe5028dc674e4575b6f2c7ba4c y reclamó refs/heads/lease/T-030 sobre 3b6e2fa6e9b84bfea55f0bc3c150957c6c03f8d1. Git confirmó * [new branch] el 2026-12-21T05:07:06Z. Se conserva el PR #93.
- **Programación independiente:** 02 · Fixtures para agregación y trazabilidad AP763 sin certificar cobertura.
- **Rutas del corte:** `tests/coverage-aggregate.test.ts`, `experiments/coverage-*.mjs`.
- **Aceptación local:** Detectar archivos omitidos, doble conteo y métricas incompatibles con datos sintéticos.
- **Integración y validación:** T-029/014/016/018/028 antes de campaña integral. Para cierre local, E2E con emulador, cuatro métricas, seguridad, p95 de laboratorio, modelo de costo y ensayo aislado G11. Registrar pruebas físicas, cargos y recuperación operativa no verificados como deuda I02, con condiciones separadas para un uso real.
- **Ampliación autorizada por el propietario:** `package.json` y `pnpm-lock.yaml`, solo para `@vitest/coverage-istanbul@5.1.1` de desarrollo. `apps/backend/tests/i02-coverage.integration.test.ts`, `apps/web/tests/i02-coverage.test.tsx` y `apps/mobile/tests/i02-coverage.test.tsx` para las suites sintéticas de I02. Conserva los criterios y el umbral global por métrica.
- **Ampliación autorizada por el propietario:** `apps/backend/src/timed-appointment-http.ts` para tipar los cuatro límites de paginación de revisiones y correcciones de citas temporizadas y civiles. Pruebas sintéticas en la suite backend de I02. Los contratos HTTP, permisos y criterios se conservan.
- **Ampliación autorizada por el propietario:** `apps/backend/src/custom-modalities-http.ts` solo para tipar el límite de la primera página del historial de modalidades personalizadas y verificar la regresión con PostgreSQL sintético en I02. T-030 es el único escritor de esa ruta durante la corrección.
- **Ampliación autorizada por el propietario:** `apps/backend/vitest.integration.config.mjs` solo para ejecutar en serie los archivos de integración que comparten PostgreSQL sintético. Se conserva la concurrencia dentro de cada prueba.
- **Ampliación autorizada por el propietario:** `apps/backend/tests/persistence.integration.test.ts` para preparar y revertir una muestra sintética dentro de la transacción del plan de consulta. Se conservan consulta, aserción e índices.
- **Subtareas de la ficha**
  - I02.01. Regresión integral
  - I02.02. agregación V8/Istanbul
  - I02.03. ZAP/Semgrep/Gitleaks/Trivy
  - I02.04. axe, teclado, árbol de accesibilidad y emuladores. Registrar deuda física.
  - I02.05. k6 y ARM
  - I02.06. ensayo RPO/RTO y presupuesto
  - I02.07. registrar riesgos y requisitos pendientes para operación real
- La IA valida métricas y umbrales técnicos en el protocolo reproducible versionado, con evidencia y revisión independiente. Cualquier criterio sin insumos queda pendiente técnicamente. Revisar por separado los riesgos legales y operativos al solicitar un uso real.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.

#### Hijos de T-030 · AP763 y G05

Máquina A ejecuta cada módulo con reserva atómica propia, rama desde `origin/develop` y PR a `develop`. Registrar el reclamo en esta ficha antes de editar. El padre serializa `TASKS.md`. Cada hijo puede escribir sus modelos, trazas y evidencia en `docs/operacion/evidencias/I02/<ID>/` y los archivos indicados abajo. Usar TLA-ts global con dominios finitos y datos ficticios. Cada prueba debe reproducir una traza sobre el módulo real, comprobar estados observables y aumentar cobertura. Ejecutar `pnpm verify` y `pnpm test:coverage` por módulo y documentar los bloqueos tras tres intentos. Conservar todas las fuentes en el denominador.

| ID | Estado | Rama | Alcance y archivos de prueba permitidos |
| --- | --- | --- | --- |
| T-030a | DONE · A (GPT-6.3 Astra), lease/T-030a creado por osbaldoXxC con * [new branch] sobre 3b6e2fa el 2026-12-21T05:08:34Z | `feat/coverage-calendarios` | Calendarios civil y temporizado de ambos clientes. Paginación, validación, reintentos y respuestas obsoletas. `apps/web/tests/coverage-calendars.test.ts`, `apps/mobile/tests/coverage-calendars.test.ts` y `tests/fixtures/calendar-hooks.ts`. |
| T-030b | DONE · A (GPT-6.3 Astra), lease/T-030b creado por osbaldoXxC con * [new branch] sobre 77012d0 el 2026-12-21T05:18:37Z | `feat/coverage-web` | Resto de Web, incluidos edición, sesión, colaboración y voz. `apps/web/tests/coverage-web-*.test.tsx` y `apps/web/tests/coverage-web-controls.ts` para compartir el montaje de React entre editor, series y otras suites Vitest. T-030b es el único escritor. |
| T-030c | DONE · A (GPT-6.3 Astra), lease/T-030c creado por osbaldoXxC con * [new branch] sobre 3d78247 el 2026-12-21T07:03:29Z | `feat/coverage-movil` | Resto de Móvil, incluidos agenda, colaboración, permisos y estados sin conexión. `apps/mobile/tests/coverage-mobile-*.test.tsx` y `apps/mobile/tests/coverage-mobile-controls.tsx` para montar React y simular controles nativos sin dependencias adicionales. Se autoriza corregir `apps/mobile/src/AppointmentSearch.tsx` para limpiar resultados tras perder acceso y `apps/mobile/src/CollaborationLists.tsx` para impedir la aprobación de campos en blanco. Se mantiene la configuración de seguridad. T-030c es el único escritor. |
| T-030d | DONE · A (GPT-6.3 Astra), lease/T-030d creado por osbaldoXxC con * [new branch] sobre 44ed1a2 el 2026-12-21T18:30:51Z | `feat/coverage-backend` | Backend si queda por debajo del 80 %. Verificar operaciones con datos ficticios y documentar si ya alcanza el umbral. `apps/backend/tests/coverage-backend-*.test.ts` y `apps/backend/tests/coverage-backend-http.fixture.ts` para compartir servidor local y respuestas sintéticas de Prisma. |
| T-030e | DONE · A (GPT-6.3 Astra), lease/T-030e creado por osbaldoXxC con * [new branch] sobre 9ed267f el 2026-12-21T19:11:21Z | `feat/coverage-integracion` | Fuentes compartidas y brechas restantes. `tests/coverage-shared-*.test.ts` y `apps/{web,mobile,backend}/tests/coverage-residual-*.test.ts`. Consolidar V8/Istanbul sobre la misma revisión tras integrar a–d. |

T-030c · [PR #127](https://github.com/osbaldoXxC/angendaVirtual/pull/127) integrado en 44ed1a2 tras revisión de 9d07115 y CI quality y windows-security PASS. GPT-6 Luna realizó la campaña de pruebas y la revisión independiente. Se añadieron 3.904 casos Vitest con 482 trazas de 61 modelos TLA-ts. Las dos correcciones autorizadas cubren pérdida de acceso al paginar y rechazo de parches con texto vacío. Windows, pnpm verify PASS con 7.099 Vitest, 34 omitidas y 27 Node/Edge. pnpm test:coverage y pnpm format:check PASS. Los 92 archivos de Móvil alcanzan el umbral por métrica aplicable. V8 móvil 96,13 / 95,70 / 91,04 / 91,97 % en líneas, funciones, ramas y sentencias. Global V8 66,21 / 74,28 / 69,16 / 63,78 %. G05 parcial. Los controles simulados no certifican dispositivos físicos.

T-030d · [PR #128](https://github.com/osbaldoXxC/angendaVirtual/pull/128) integrado en 9ed267f. Revisión independiente de 20519e0 y CI quality y windows-security PASS. GPT-6 Luna ejecutó la campaña y la revisión. Las 23 suites reproducen 458 trazas de 23 modelos con 1.470 casos nuevos de agenda, sesiones, identidad, recordatorios y trabajos de texto y voz. En Windows pasaron pnpm verify (8.569 Vitest, 34 omitidas, 27 Node/Edge), pnpm test:coverage, pnpm format:check y tsc estricto dirigido. Backend V8 65,31 / 71,83 / 56,43 / 63,47 % en líneas, funciones, ramas y sentencias. Global V8 83,66 / 88,78 / 80,34 / 80,58 %. Las pruebas de transporte con servicios simulados no demuestran formalmente autorización. Integración pendiente en T-030e e I02.

T-030e · [PR #129](https://github.com/osbaldoXxC/angendaVirtual/pull/129) integrado en 87ef98a. GPT-6 Luna ejecutó la campaña y la revisión independiente de 3e168f0. CI quality y windows-security PASS. Un modelo de 21 estados, 20 trazas y 28 casos de caché compartida. Las cuatro métricas dirigidas alcanzaron el 100 %. En Windows pasaron pnpm verify (8.597 Vitest, 34 omitidas, 27 Node/Edge), pnpm test:coverage y pnpm format:check. V8 global 83,71 / 88,81 / 80,37 / 80,64 % en líneas, funciones, ramas y sentencias. La medición conjunta se registra en el padre.

T-030 · [PR #93](https://github.com/osbaldoXxC/angendaVirtual/pull/93). Cinco hijos integrados y dos entradas adicionales de Móvil verificadas en el padre. En 8389bd9 se validaron 331 fuentes, 141 modelos, 1421 trazas y 8254 casos derivados. [Informe AP763 y G05](docs/operacion/evidencias/I02/cobertura-v8.md) y [contadores por área](docs/operacion/evidencias/I02/cobertura-t030.json). V8 ordinario de 14,54 / 14,13 / 10,19 / 13,85 % a 84,04 / 89,00 / 80,69 / 80,96 %. V8 e Istanbul por ruta 89,95 / 93,00 / 85,57 / 86,64 % en líneas, funciones, ramas y sentencias. Se verificaron también App.tsx y el laboratorio de Maestro fuera de las 92 fuentes de src de Móvil. Ningún hijo BLOCKED. GPT-6 Luna ejecutó la campaña consolidada. Liberación autorizada de las seis reservas de A tras comprobar DONE en origin/develop y las referencias exactas. El cierre de cobertura habilita T-031 y conserva separada la evidencia del resto de gates.

T-030a · [PR #125](https://github.com/osbaldoXxC/angendaVirtual/pull/125) integrado en 77012d0. Revisión independiente de 9349066 y CI quality y windows-security PASS. Con cuatro trazas de TLA-ts, las 42 pruebas verifican paginación, sesión y recuperación en ambos clientes. Los cuatro hooks pasaron de cero a 96,59 % de líneas, 90 % de funciones, 87,04 % de ramas y 93,30 % de sentencias. pnpm verify y pnpm test:coverage PASS. Global V8 15,20 / 15,01 / 10,76 / 14,54 % respectivamente. G05 parcial.

T-030b · [PR #126](https://github.com/osbaldoXxC/angendaVirtual/pull/126) integrado en 3d78247 tras revisión independiente de 1053ee2 y CI quality y windows-security PASS. Las 50 suites reproducen 442 trazas de 54 modelos TLA-ts con 2.795 casos nuevos. En Windows pasaron pnpm verify (3.195 Vitest, 34 omitidas, 27 Node/Edge), pnpm test:coverage y pnpm format:check. Los 86 archivos Web superan o igualan 80 % individual en cada métrica aplicable. Web V8 97,83 / 97,77 / 91,36 / 93,51 % en líneas, funciones, ramas y sentencias. Global V8 40,44 / 44,38 / 38,57 / 38,80 %. Los modelos generan recorridos y las pruebas React ejercitan manejadores con datos ficticios. G05 parcial, sin certificar dispositivos físicos ni integración.

### T-016 — M02 — Móvil agenda

- **ID:** T-016
- **Assignee/Machine:** A
- **Ficha de origen:** [M02](docs/gobierno/tareas/M02.md) · F04 · P1
- **Objetivo:** Completar la agenda móvil con calendario, editor, colaboración y avisos, con pruebas nativas y de conectividad.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/mobile/src/CalendarViews.tsx`, `apps/mobile/src/AppointmentEditor.tsx`, `apps/mobile/src/Collaboration*.tsx`, `apps/mobile/src/NotificationInbox.tsx`, `apps/mobile/src/PushConsent.tsx`, `apps/mobile/src/Reminder*.tsx`, `apps/mobile/src/useCivilCalendar.ts`, `apps/mobile/src/useTimedCalendar.ts` (derivado de ficha M02).
- **Rutas ratificadas del módulo:** `apps/mobile/.maestro/agenda/**`. Flujos de agenda y consentimiento con datos ficticios.
- **Ampliación autorizada por el propietario:** apps/mobile/src/MobileApp.tsx, solo ajuste de la fila de acciones del detalle a 480 px. Escritor único T-016 antes de T-017. Verificar acceso y edición en el AVD con el fixture M02, más pnpm verify.
- **Autorización adicional del propietario:** `expo-crypto@58.0.9`, manifiesto móvil, lockfile y `apps/mobile/src/push-device-id.ts` para usar UUID v4 nativo en el editor y el flujo de consentimiento. Lease `contract-mobile-uuid` adquirido por Máquina A sobre `bf9bf06`. El cotejo del tarball MIT oficial y SRI coincide con el lockfile. No solicita permisos adicionales.
- **Dependencias:** T-015 (M01), T-011 (A06), T-012 (A07)
- **Condiciones de la ficha:** Matriz plataformas y dispositivos, auditoría dependencias.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) Maestro y pruebas físicas, TalkBack/VoiceOver, consentimiento y permisos.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Corte independiente de B (M02.02/03, AP24, AP1076, AP1164)**. En `apps/mobile/src/PushConsent.tsx` descartar decisiones y operaciones pendientes al cambiar de sesión o salir del primer plano. En `apps/mobile/tests/notification-inbox.test.mjs` simular permiso tardío y denegación de una sesión previa, sin registrar tokens ni alterar la sesión de M01.
- **Evidencia local B en 1a5b779**. Windows, `vitest run apps/mobile/tests/notification-inbox.test.mjs` PASS en Edge con entorno simulado y `pnpm verify` PASS. Permiso tardío descartado tras cambio de sesión y segundo plano, 401 anterior sin cerrar la sesión nueva y sin generar tokens. Siguen pendientes la integración de M01, A06 y A07, Maestro y dispositivos reales.
- **M02.02/03 · AP24, AP1076, AP1077, AP1164**. En `apps/mobile/src/NotificationInbox.tsx` validar el orden de la página, su límite y el avance del cursor conforme al buzón del backend, sin recuperar entradas anteriores ni conservar detalles si se pierde acceso. En `apps/mobile/tests/notification-inbox.test.mjs` simular paginación válida, repetida y denegada. Sin cambiar la API ni registrar tokens.
- **Evidencia local B en b08f0df**. Windows y Edge. `vitest run apps/mobile/tests/notification-inbox.test.mjs` y `pnpm verify` PASS. Primera página de 50 y continuación a 51 avisos, repetición del último elemento, orden inválido, cursor incongruente y 403. La prueba con entorno móvil simulado descartó los detalles y no solicitó tokens. Validación nativa y dependencias de integración pendientes.
- **Estado:** DONE · Máquina A · [PR #98](https://github.com/osbaldoXxC/angendaVirtual/pull/98), squash `5d18fc6`. `pnpm verify` PASS (263 Vitest y 20 Node/Edge) y revisión independiente sobre `6ede255`; CI `quality` y `windows-security` PASS. Android emulado a 960 y 480 px, edición persistida, permiso denegado, buzón accesible, revocación y bloqueo de regreso verificados. Dispositivos físicos, iOS, lectores nativos y entrega push real quedan como deuda I02.
- **Validación IA nativa en `5eb2630` (AP24, AP1076, AP1077, AP1164).** AVD Android 14/API 34 x86_64 aislado, modo avión, APK firmado v2 y alineado SHA-256 `d016c1a44cecd71152c73f10c176cce1516eb3cad4e061a9acb6ce4191767aa6`, bundle Hermes `ba2d4fa38b020c1c0612b99de31956a54edc8e9d2f70d4c98e2ae94a730a4521`. PASS inicio bloqueado, huella virtual, LOGIN ficticio, edición de título a 960 px con UUID v4 exigido por el fixture, solicitud y denegación del permiso, detalle de buzón disponible sin push, 403 retira detalle y regreso de segundo plano bloqueado sin datos. `pnpm exec vitest run apps/mobile/tests/notification-inbox.test.mjs` PASS. FAIL a 480 px: no se puede alcanzar «Editar cita» porque su fila desborda. I02 conserva matriz física, iOS, TalkBack/VoiceOver y entrega push real.
- **Regresión nativa en `6ec183c` (AP24, AP1076, AP1077, AP1164).** PASS en Android 14/API 34 x86_64, 480 × 960 px y 240 dpi, con modo avión y Wi-Fi desactivado. Desde el detalle, «Editar cita» quedó dentro del viewport (`[274,721][414,787]`), abrió la revisión 1 y guardó el título ficticio «Cita ficticia M02 480», visible de nuevo en buzón y agenda. Bundle Hermes SHA-256 `820493dae4d6e29b016f5a49c479273b1c0580de05de550a4059f61154f40c02`. APK alineado, con firma v3 verificada, SHA-256 `21d22931c01c0ad50ef27856d599e87de41c2a2eb3c6c4a35e13a37d8c9b700f`. Reserva `lease/contract-mobile-app` de Máquina A sobre `d42f195` hasta cerrar T-016.
- **Programación independiente:** 02/03 · Panel de consentimiento y estados de aviso sin registrar token.
- **Rutas del corte:** `apps/mobile/src/PushConsent.tsx`, `apps/mobile/src/NotificationInbox.tsx`.
- **Ampliación local de B:** M02.02/03 · AP1076/AP1164. Prueba local en apps/mobile/tests/notification-inbox.test.mjs. En NotificationInbox.tsx descartar la vista y respuestas tardías del buzón al cambiar de sesión o salir del primer plano. Probar en Edge con sesión, eventos de aplicación y datos ficticios. Sin registrar tokens ni modificar el transporte.
- **Aceptación local:** Denegar push conserva aviso interno. Revocar limpia vista sin filtrar contenido.
- **Integración y validación:** H2/H3, sesión M01, API A06 y revalidación A07. Maestro, TalkBack, VoiceOver y conexión irregular antes de cierre.
- **Subtareas de la ficha**
  - M02.01. Calendario y editor
  - M02.02. delegación y avisos
  - M02.03. accesibilidad nativa
  - M02.04. red 4G/WiFi y errores
  - M02.05. E2E
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- **Laboratorio M02 de Máquina A.** En 9c17389, export:embed de apps/mobile/.maestro/agenda/fixture.tsx generó bundle Android x86_64 de laboratorio, SHA-256 d235e204ce3af4e1f475a626a5a537cae16bc5a908874b38118e357802a87540. El fixture rechaza tráfico externo y simula LOGIN, citas, notificaciones y revocación. Generación nativa y AVD Android 36 en Máquina A. El bundle por sí solo no acredita un escenario de emulador.


- **Ensayo API 34 en Máquina A.** Android 14 x86_64 sin red, APK de laboratorio v3 en `2eb04d6…` con bundle previo a Expo Crypto. LOGIN ficticio y huella virtual, detalle de asignación visible, revocación 403 elimina detalle y muestra acceso perdido, y retorno desde segundo plano exige desbloqueo. El intento de consentimiento detectó la ausencia de `globalThis.crypto.randomUUID` en Hermes; sustituido en `9a7af4d` con autorización. Falta compilar y repetir con la nueva dependencia nativa antes de declarar permisos y edición aprobados. Despliegue, tokens de push reales y lectores de pantalla físicos quedan en I02.

### T-031 — I03 — Entrega manual autorizada

- **ID:** T-031
- **Assignee/Machine:** A
- **Ficha de origen:** [I03](docs/gobierno/tareas/I03.md) · F07 · P0
- **Objetivo:** Preparar y verificar por IA el ensayo local de entrega, con comprobaciones de versión, respaldo, rollback y operación simulada.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `docs/operacion/ENTREGA-I03.md` para el informe tras T-030. El propietario autorizó también `infra/terraform/agenda/runtime/build.ps1` y `infra/terraform/agenda/runtime/Dockerfile.backend` solo para empaquetar relative-day.ts y spanish-duration.ts.
- **Dependencias:** T-030 (I02)
- **Condiciones de la ficha:** Usar entorno local aislado, datos ficticios y roles de ensayo. La designación operativa del suplente queda como deuda I03.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G13) Evidencia I02 integrada, SHA/digest y respaldo verificados, ensayo local de entrega y rollback comprobado por IA, sin publicación ni promoción real. Registrar deuda operativa de I03 y sus límites.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** Codex (Máquina A)
- **Estado:** DONE · Máquina A · [PR #130](https://github.com/osbaldoXxC/angendaVirtual/pull/130), squash `a88520b`. Sin dependientes pendientes.
- **Validación IA:** T-030 integrado. [Ensayo G13](docs/operacion/ENTREGA-I03.md) desde 97b7a9c con Docker Linux AMD64, HTTPS, migración PostgreSQL de 78 a 80, respaldo SHA-256 y recuperación a 78 con propietario y calendario intactos. Repetición y revisión independiente sobre `c238a03` en el PR, imagen `sha256:e70e554a72d2a27ba0462a17e72fedb3411be1209c46ac91f97b779951096c03`. pnpm verify y los cuatro controles de CI pasaron. La operación real permanece como deuda I03.
- **Subtareas de la ficha**
  - I03.01. Verificar SHA/digest del entregable sin promover a main
  - I03.02. verificar backup y rollback
  - I03.03. verificar el alcance y los permisos del ensayo
  - I03.04. simular ventana y aviso
  - I03.05. ensayar publicación y despliegue en local
  - I03.06. verificación y reporte

### T-028 — ML10 — Voz y TTS

- **ID:** T-028
- **Assignee/Machine:** A
- **Ficha de origen:** [ML10](docs/gobierno/tareas/ML10.md) · F05 · P1
- **Objetivo:** Completar la interacción de texto y voz, con TTS local candidato, controles de reproducción y alternativa textual.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/local_speech.py`, `packages/agenda_nlu/src/agenda_nlu/voice_preview.py`, `apps/web/src/VoicePrivacyPanel.tsx`, `apps/web/src/localVoiceFeedback.ts`, `apps/web/src/NluConversation.tsx`, `apps/web/tests/local-voice-feedback.test.cjs`, `apps/web/tests/nlu-conversation.test.cjs`, `packages/agenda_nlu/tests/test_local_speech.py` (derivado de ficha ML10).
- **Rutas ratificadas del módulo:** `packages/agenda_nlu/src/agenda_nlu/piper_adapter.py` y `packages/agenda_nlu/tests/test_piper_adapter.py`. Solo evaluación local tras auditoría. Integración nativa o web adicional requiere matriz compatible y rutas propias.
- **Dependencias:** T-026 (ML08), T-027 (ML09)
- **Condiciones de la ficha:** Piper licencias/compatibilidad y rendimiento por evaluar, configuración privacidad.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08, G09, G10) Flujo E2E sin acceso indebido, voz automática solo entrada voz, permisos por tipo, alternativa textual.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · Máquina A · [PR #92](https://github.com/osbaldoXxC/angendaVirtual/pull/92), squash `289daea`. PostgreSQL/Redis desechables, voz española sintética con Vosk, revisión protegida y una sola plaza STT/NLU. `pnpm verify` PASS (358 Vitest, 27 Node/Edge), integración 18/18 y CI verde en `62d5ecf`. Captura y reproducción físicas, inteligibilidad, batería y empaquetado por plataforma como deuda I02.
- **Montaje STT autorizado por el propietario** en `apps/backend/src/ml-coordinator.ts`, `apps/backend/src/ml-coordinator-http.ts`, `apps/backend/src/server.ts` y pruebas de integración de T-028. Mantener la sesión de revisión vigente, la plaza global compartida y los datos sintéticos en RAM.
- **Evidencia previa:** Filtro de datos por tipo y revocación de ámbito sobre `9e55220` y `5f7eb69`. Cinco pruebas Node PASS, incluida la matriz de 32 combinaciones de permisos; la rama conserva el ensayo web sintético `eebd087`.
- **Evaluación local ML10.02:** Windows AMD64, Python 3.12.4 y Piper 1.9.2, wheel oficial GPL-3.0-or-later verificado (`0c89e953a9a8dd43fbac1137774607a6d8dc41364575c8ac743e17f5b1ff526c`). Voz candidata `es_MX-ald-medium`, ref `4a409e3`. La ficha de la voz declara Unlicense para su conjunto de datos y CC0 para el modelo base. SHA-256 ONNX `6ca4b9bc22b3fa19792c212822186fa0f34cb73c1bdced6be83e4038aa946e10`, configuración `f0c958eed7d2de607746a9b3b140f0eafa9c58ab08eef472d0105f852ed5d3c4`. 42 síntesis en RAM con tres frases ficticias. PCM válido mono/22.050 Hz, carga local 717,35 ms y mediana 129,00 ms a 1×. Velocidades 0,5×/1×/2× con medianas de duración 5,735/3,088/1,741 s. Se midió en un equipo con otras validaciones activas. Quedan por evaluar reproducción, inteligibilidad, batería y empaquetado por plataforma en I02. [Piper en PyPI](https://pypi.org/project/piper-tts/1.9.2/), [ficha de ald](https://huggingface.co/rhasspy/piper-voices/blob/4a409e3/es/es_MX/ald/medium/MODEL_CARD).
- **Programación independiente:** 03/06 · Filtro de voz y retorno a texto sin sintetizador.
- **Rutas del corte:** `apps/web/src/localVoiceFeedback.ts`, `apps/web/tests/local-voice-feedback.test.cjs`.
- **Aceptación local:** Todos los tipos sensibles apagados inicialmente y silencio si no se verifica el permiso.
- **Integración y validación:** H6. T-026 y T-027 integrados. Conservar evaluación local de Piper y deuda de validación por plataforma. Reclamar el contrato de conversación antes de editar NluConversation.tsx.
- **Subtareas de la ficha**
  - ML10.01. Integrar texto/voz
  - ML10.02. Piper local candidato
  - ML10.03. privacidad vocal opt-in
  - ML10.04. pausar/reanudar/detener
  - ML10.05. velocidades 0.5–2 por 0.25
  - ML10.06. fallback texto
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.

### T-026 — ML08 — NLU textual

- **ID:** T-026
- **Assignee/Machine:** A
- **Ficha de origen:** [ML08](docs/gobierno/tareas/ML08.md) · F05 · P1
- **Objetivo:** Completar la integración del NLU textual, con coordinador global, cuotas, reintentos, confirmaciones e historial privado.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/nlu-running-job.ts`, `apps/backend/src/nlu-text-turn.ts`, `apps/backend/src/nlu-proposal-confirmation.ts`, `apps/backend/tests/nlu-text-turn.test.ts`, `apps/backend/tests/nlu-proposal-confirmation.test.ts`, `apps/web/src/NluConversation.tsx` (derivado de ficha ML08).
- **Rutas ratificadas del módulo:** `apps/backend/src/nlu-queue-policy.ts`, `apps/backend/src/nlu-redis-coordinator.ts`, `apps/backend/src/ml-coordinator.ts`, `apps/backend/src/nlu-history.ts`, `apps/backend/src/nlu-feedback.ts` y `apps/backend/tests/nlu-*.test.ts` del alcance. El coordinador mantiene una sola autoridad de admisión.
- **Ampliación autorizada por el propietario:** `apps/backend/src/ml-coordinator-http.ts` y `apps/backend/src/application-http.ts` para montar el coordinador, solo en serie con T-018. `apps/backend/prisma/schema.prisma` y `apps/backend/prisma/migrations/20261218000200_nlu_private_history/migration.sql` para historial privado con caducidad de 30 días por mensaje. Escritor único T-026 en `lease/contract-schema-prisma` y `lease/contract-migrations` sobre `d42f195`. El montaje compartido está reservado a T-026 mediante `lease/contract-application-http` sobre `8bd47cb`; Git confirmó `[new branch]` tras la liberación de T-018. AP419, AP420, AP436, AP481, AP482 y AP1021–AP1024. Migración aditiva y pruebas sintéticas de ámbito y caducidad, sin datos reales.
- **Reserva de conversación web:** `lease/contract-nlu-conversation` de Máquina A sobre `18d6c72`. Git confirmó `[new branch]`. T-026 enlaza el transporte textual en `NluConversation.tsx` antes de que T-028 lo edite.
- **Ampliación de feedback autorizada por el propietario:** ampliación aditiva de `apps/backend/prisma/schema.prisma` y `apps/backend/prisma/migrations/20261218000300_nlu_feedback_retention/migration.sql`, bajo los leases de esquema y migraciones ya reservados a T-026. AP1026–AP1030 y AP1051–AP1055. Valoración voluntaria local con motivo categórico opcional, separada del historial y caducidad de 30 días. No habilita acceso técnico individual ni vincula los datos a entrenamiento.
- **Arranque local autorizado por el propietario** en `apps/backend/src/connected-application.ts`, `apps/backend/src/server.ts` y `apps/web/src/main.tsx`, con escritor único T-026. El ensayo HTTPS usa un cliente con custodia sintética. La activación local no concede autoridad de escritura. La validación con recuperación operativa se conserva como deuda I02/I03.
- **Reintento del trabajador autorizado por el propietario** en `apps/backend/src/nlu-python-worker.ts`. T-026 es el escritor único para la señal de fallo de inicio `EAGAIN` en NLU textual tras confirmar el cierre. STT conserva su comportamiento.
- **Dependencias:** T-025 (ML07), T-011 (A06), T-012 (A07)
- **Condiciones de la ficha:** Lua y equidad por evaluar, acceso feedback pendiente, límites de texto y contexto.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08, G09, G10) Espera y ejecución 60 s independientes, reintento dentro plazo, estados 15 min, historial privado 30 días por mensaje, no bypass.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · Máquina A · [PR #89](https://github.com/osbaldoXxC/angendaVirtual/pull/89), squash `a00c36b`. Arranque HTTPS y transporte web con Redis, PostgreSQL de custodia y peso sintético de Python. Reinicio transitorio del trabajador confirmado sin vencer ni ampliar los 60 s originales. `pnpm verify` PASS, 358 Vitest y 20 Node/Edge. CI verde en `e85b3de`. Operación y recuperación reales como deuda I02/I03.
- **Programación independiente:** 01/03 · Simular política de equidad y cuotas, sin crear cola activa.
- **Rutas del corte:** `apps/backend/src/nlu-queue-policy.ts` (ruta futura), `apps/backend/tests/nlu-queue-policy.test.ts` (ruta futura).
- **Aceptación local:** Límite global 1, pendientes 20/5, tiempos independientes, ningún trabajo duplicado al vencer.
- **Integración y validación:** H6. Con T-025/A06/A07 probar Lua y fencing. Resolver transición desde ml-coordinator.ts sin dos autoridades de admisión y reservar integración HTTP.
- **Subtareas de la ficha**
  - ML08.01. Coordinador Redis
  - ML08.02. cuotas 20/5 y una activa
  - ML08.03. equidad/atomicidad/reintento
  - ML08.04. polling 1–5 s
  - ML08.05. confirmaciones
  - ML08.06. historial/feedback/títulos
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- **Ampliación local de B en las mismas rutas:** ML08.01/03 · AP798/AP801/AP802/AP804/AP807. Simular rotación entre tres o más cuentas, cancelación y vencimiento con reloj y trabajos ficticios. Pruebas Vitest sin cola real, Redis ni cambios del coordinador. ML08.03 · AP855–AP859. En las mismas rutas, simular un único reintento tras cese efectivo y autorización vigente dentro de los 60 s originales. Sin ejecutar trabajadores, Redis ni audio.
- **Avance Máquina A:** 3b9abd2, 17 pruebas dirigidas. Redis 8.0.5 aislado concedió 1 de 12 reclamos concurrentes. La plaza permaneció asignada al vencer, el resultado vencido quedó bloqueado y un identificador anterior no pudo reclamar liberación. Tres cuentas recibieron los primeros tres turnos. Cese real del trabajador, historial de 30 días y transición de la autoridad de admisión pendientes de integración.
- **Reintento y descarte:** ae02ad4 y aee7d97. Redis 8.0.5 concedió un solo reintento entre doce, conservó el plazo original y rechazó concesiones anteriores o expiradas. PostgreSQL 18.7 aislado con 78 migraciones verificó descarte al cambiar la revisión del vínculo y revalidación del trabajador al entregar. 22 pruebas dirigidas y 14 de integración pasaron, con dos omitidas por configuración. Falta conectar la admisión, ejecutar el cese real y persistir historial con retención de 30 días.
- **Evidencia IA del coordinador:** `2315d77`, Redis 8.0.5 aislado, imagen `sha256:6c8e66693fa71bad36ae06c75c990446ad01dbd4b081dd847eb9869f20d7c6ee`, sin red ni disco persistente. Tres pendientes en el mismo milisegundo y UUID en orden adverso dieron `a1,b1,a2`; se conservó FIFO por cuenta y cada concesión fue liberada explícitamente. `459a0ae`, PostgreSQL 18.7 desechable, `nlu-coordinator-rpo.integration.test.ts` PASS con transacción preparada. Una concesión vigente se proyecta sobre la única plaza SQL, un segundo intento y una concesión obsoleta son rechazados, y la solicitud de cancelación conserva la plaza hasta confirmar el cese. Repetir el cierre reconocido no cambia el estado. Queda pendiente conectar la admisión y el despacho al anfitrión HTTP; la prueba de PostgreSQL inyecta la validez de la concesión y la prueba Redis ejecuta el Lua real por separado.
- **Integración local del runtime:** `6c3c2c6`, Redis 8.0.5 y PostgreSQL 18.7 desechables en un mismo ensayo de `nlu-coordinator-rpo.integration.test.ts` con custodia preparada. El primer ensayo reprodujo una diferencia de seis horas en la conversión de fechas PostgreSQL. Se usan instantes UTC explícitos al escribir y milisegundos Unix al leer; volvió a pasar el ensayo. Una instrucción ficticia fue admitida por Redis, ejecutada una vez con inferencia sintética y devuelta como un resultado público filtrado; otra credencial recibió `unauthorized`. `pnpm verify` PASS con 322 Vitest y 20 Node/Edge. En `6299a82`, la aplicación HTTP monta el router solo si recibe el runtime configurado. El mismo ensayo con Redis y PostgreSQL preparados pasó a través de `createApplicationHttpApp`: rechazo 403 sin CSRF, recibo 201 y polling 200 con `no-store`, una sola inferencia por trabajo. Falta componer Redis y el modelo en el arranque normal y conectar el punto de entrada web.

### T-018 — S02 — Sincronización offline

- **ID:** T-018
- **Assignee/Machine:** A
- **Ficha de origen:** [S02](docs/gobierno/tareas/S02.md) · F04 · P1
- **Objetivo:** Completar la sincronización offline con cola cifrada, revalidación, idempotencia y resolución manual de conflictos.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/mobile/src/offline/preparation.ts`, `apps/mobile/src/offline/sync-coordinator.ts`, `apps/mobile/src/offline/conflict.ts` (derivado de ficha S02).
- **Rutas ratificadas del módulo:** `apps/backend/src/sync-http.ts`, `apps/backend/src/sync-batch.ts` y `apps/mobile/src/offline/sync-*.ts`. Endpoint y lotes. Añadir `apps/backend/tests/sync-*.test.ts` mediante L. Composición HTTP y tipos aparte.
- **Ampliación autorizada por el propietario:** `apps/backend/src/application-http.ts` y `apps/backend/tests/sync-*.test.ts` para montar y verificar el lote con la autoridad de cada operación. `apps/mobile/src/MobileApp.tsx` y `apps/mobile/src/offline/sqlcipher-candidate.ts` para conectar la cola cifrada, sincronizar al reconectar y presentar conflictos manuales. Máquina A adquirió el contrato móvil tras integrar T-017.
- **Dependencias:** T-017 (S01), T-011 (A06)
- **Condiciones de la ficha:** Contrato sync y manejo de rechazos/transacciones antes de ejecutar.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) Sin overwrites ni bypass, borradores autorizados hasta resolución/vencimiento, recuperación y revocación probadas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · Máquina A · [PR #100](https://github.com/osbaldoXxC/angendaVirtual/pull/100), squash `14f30f1`. `pnpm verify` PASS con 322 Vitest y 20 Node/Edge, `quality` y `windows-security` PASS sobre `22e0970`. Android emulado, PostgreSQL de custodia y ensayos de conflicto/OTP, con deuda física I02.
- **Evidencia IA parcial S02:** `d3bab24`, APK de fixture `ad33812b8091225c45aa096fb7a1aaf55ca5c3cb8eb753647996d9b0707374c6`, firma v2/v3 y alineación confirmadas. Android 14/API 34 x86_64, 480 × 960 px, huella virtual y red ficticia sin salida. Se preparó una cancelación cifrada contra revisión 1; la reconexión detectó revisión 2 y suspendió el envío. La decisión explícita en pantalla preparó una nueva operación, y un recibo correlacionado del servidor de prueba confirmó revisión 3. `596a685` y `be380f1` verifican recuperación de recibos perdidos y borrado de rechazos definitivos. `122104e` prepara creación privada, edición de campos permitidos y comparación manual en Android; su prueba de dispositivo sigue pendiente. Conserva pruebas físicas, iOS y variantes reales de red como deuda I02.
- **Combinación y custodia:** `66015c1`, APK v2/v3 `1e3516af7821af30cb4e92e13c0b1780ac47984235195d05c15acc630632c47c`, Android 14/API 34 x86_64 y 480 px. El borrador editó el título sin red; al reconectar comparó las revisiones 1 y 2, y la combinación explícita preservó el motivo nuevo del servidor. Se observó el nuevo título en agenda y «Edición · Confirmado por el servidor» para revisión 3. El fixture rechaza un motivo desactualizado. La eliminación exige vista de impacto vigente antes de enviar; el borrador sustituido se retira atómicamente.
- **Colaboración y OTP:** `de0ec8b` guarda solo comentarios propios, encargos propios, delegaciones del propietario y referencias de solicitudes autorizadas. La aprobación queda fuera del lote y usa la ruta en línea del propietario con OTP. `pnpm exec vitest run apps/mobile/src/offline/sync-coordinator.test.ts apps/mobile/src/offline/conflict.test.ts apps/mobile/tests/offline-lifecycle.test.ts` PASS 46/46 y `pnpm verify` PASS 321 Vitest + 20 Node/Edge. Datos ficticios y caducidad de 168 h sin renovar por abrir el almacén.
- **Trazabilidad S02, emulador:** AP193, AP195, AP205 y AP1125 PASS, comandos de fixture Hermes `expo export:embed` y `adb` en Windows y Android 14/API 34 x86_64, `d3bab24` y `66015c1`. Reconexión, conflicto retenido, cancelación y edición con combinación explícita. AP194, AP197 y AP1126 PASS en `de0ec8b`, APK `12b42ecf98931e5ab3b8c0d0ab6502b27911eee6484d1a33f513c4508f7aec2f`. Se guardó una cancelación pendiente, el backend de fixture devolvió 401 al reconectar y la app retiró los datos y volvió al inicio de sesión, con avión activo y Wi‑Fi apagado. Prueba de red y credencial ficticias.
- **Trazabilidad S02, backend y contrato:** AP194 y AP203 PASS en PostgreSQL 18.7 desechable con custodia preparada, `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage.enabled=false --no-file-parallelism apps/backend/tests/sync-postgres.integration.test.ts`, 1/1 sobre `c8cc6c7`. Una creación persistida, reenvío idempotente, rechazo por ámbito ajeno, conflicto que detiene descendientes y sesión revocada con 401, sin mutaciones adicionales. `89b4185`, `pnpm exec vitest run apps/mobile/src/offline/sync-coordinator.test.ts apps/backend/tests/sync-http.test.ts`, 17/17 PASS. AP196, AP198, AP204, AP208–AP211 y AP1127 en el alcance de contrato: revisión que vuelve a cambiar, delegación y edición de asistente encaminadas a los servicios existentes, exclusión de la aprobación del lote, código online del propietario, revisión obsoleta y descarte seguro. AP187–AP192 y AP212, control sintético heredado del ciclo S01; AP213 simula reanudación. Deuda I02, NO EJECUTADO en dispositivos físicos, iOS, suspensión real y matrices de red comerciales.
- **Programación independiente:** 04 · Comparación por campo y propuestas manuales en memoria ficticia.
- **Rutas del corte:** `apps/mobile/src/offline/conflict.ts`, `apps/mobile/src/offline/preparation.ts`.
- **Aceptación local:** Dos ediciones en conflicto exigen elección explícita. No superar las ocho operaciones.
- **Integración y validación:** H4. T-017 y T-011 antes de persistir o enviar. Contrato de lotes, OTP en línea, versión, idempotencia y RPO para aplicar.
- **Subtareas de la ficha**
  - S02.01. Cola cifrada
  - S02.02. revalidación y reautenticación
  - S02.03. versiones/idempotencia
  - S02.04. conflicto manual y borradores
  - S02.05. purga y reintentos
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.

### T-017 — S01 — Offline cifrado

- **ID:** T-017
- **Assignee/Machine:** A
- **Ficha de origen:** [S01](docs/gobierno/tareas/S01.md) · F04 · P1
- **Objetivo:** Completar el almacenamiento cifrado del snapshot móvil, el desbloqueo, el vencimiento y la purga de datos y claves.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/mobile/src/offline/offline-gate.ts`, `apps/mobile/src/offline/policy.ts`, `apps/mobile/src/offline/sqlcipher-candidate.ts`, `apps/mobile/src/offline/secure-key-store.ts`, `apps/mobile/src/offline/secure-purge-ledger-candidate.ts`, `apps/mobile/src/offline/purge-candidate.ts`, `apps/mobile/src/offline/*clock-candidate.ts`, `apps/mobile/modules/offline-monotonic/**` (derivado de ficha S01).
- **Dependencias:** T-016 (M02), T-012 (A07)
- **Condiciones de la ficha:** Cifrado, gestión de claves, reloj y alcance del snapshot con pruebas aisladas o emulador. Registrar los escenarios físicos como deuda I02.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) Sin acceso vencido, sin persistencia web, datos/claves purgados y aislamiento probado.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high). GPT-6 Astra solo como apoyo de escalado para decisiones críticas.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · Máquina A · [PR #99](https://github.com/osbaldoXxC/angendaVirtual/pull/99), squash `b7532b8`. `pnpm verify` PASS (294 Vitest y 20 Node/Edge), `quality` y `windows-security` PASS sobre `a104adf`. Captura, bloqueo, reapertura biométrica, vigencia visible y cierre local al primer intento en AVD, con deuda I02.
- **Programación independiente:** 02/04 · Política pura de vencimiento y ventana con tiempo inyectado en pruebas.
- **Rutas del corte:** `apps/mobile/src/offline/policy.ts`, `apps/mobile/src/offline/offline-gate.ts`.
- **Aceptación local:** Bloqueo si el reloj es dudoso. Purga antes de leer a 168 h. Desbloquear no extiende el plazo.
- **Integración y validación:** H4. Integrar solo con M02 y A07. Probar cifrado de archivos auxiliares, protección de claves y reinstalación con emulador y pruebas aisladas. Registrar el comportamiento de Keystore/Keychain sin verificar en equipos reales como deuda I02.
- **Subtareas de la ficha**
  - S01.01. Auditar almacenamiento/llaves
  - S01.02. ventana 30/90 días por solapamiento
  - S01.03. desbloqueo y reloj
  - S01.04. vencimiento 7 días/avisos
  - S01.05. purga logout/revocación
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- **Reserva:** Máquina A creó `refs/heads/lease/T-017` el 2026-12-16T05:55:21Z sobre `296c621a2c342dbe5028dc674e4575b6f2c7ba4c`. Git confirmó `[new branch]`.
- **Evidencia inicial:** `cedc214` (base `296c621`), Node 24.22.3 con reloj, autenticación y almacenamiento ficticios. Pasa ventana civil de 121 fechas, extremos por solapamiento, expiración a 168 h tras desbloqueo, bloqueo ante retroceso y purga ante vencimiento. Reproduje en la base una escritura que volvía a poblar el almacén después de purgar. El ajuste registra la intención durable y espera el fin del acceso antes de borrar. AP187–AP192 y AP212 tienen evidencia parcial según sus casos locales; AP213 requiere suspensión real. Falta integrar el marcador durable y validar almacenamiento y autenticación en equipos físicos.
- **Alcance autorizado:** el propietario autoriza `apps/mobile/src/MobileApp.tsx` y `apps/mobile/tests/offline-lifecycle.test.ts` para integrar bloqueo, purga y cifrado en el ciclo móvil. Máquina A, escritor único de `MobileApp.tsx` con `lease/contract-mobile-app` sobre `b43017e`; Git confirmó `[new branch]` después de liberar la reserva de T-016.
- **Avance Máquina A:** fe84ee4, 22 pruebas dirigidas. Chequeo de avisos a 48/24/1 horas sin desbloquear, purga a 168 horas antes de leer y descarte de muestras al bloquear. Marcador nativo de Android compilado en SDK 37. Montaje y ejecución nativa del ciclo completo pendientes de T-016. Dispositivos físicos, iOS y copias fuera del ámbito controlado quedan en I02.
- **Evidencia IA S01:** `60f2930` en Windows y Android 14/API 34 x86_64, AVD ficticio 480 × 960 px, Wi‑Fi apagado y modo avión. APK `ef00f1819a1dfad09f3af9f3736cec431b663131b9ad215940ad1cb801b3807d`, firma v2/v3 verificada. `adb` y la huella virtual confirmaron captura cifrada con revisión del servidor, ocultación al ir a Home, reapertura autenticada sin red y cierre local exitoso al primer intento. El servidor quedó sin confirmación de cierre porque la red estaba cortada. AP187–AP192 y AP212: `pnpm exec vitest run apps/mobile/tests/offline-lifecycle.test.ts`, 31 PASS con reloj y credencial controlados; vencimiento exacto a 168 h, bloqueo, purga y aislamiento. AP213: simulación de reanudación, sin afirmar purga durante suspensión física. `d8a1fe3` incorpora edad de validación, plazo restante y ocultación al llegar al límite. Validación de dispositivos físicos, OEM/Keychain iOS, suspensión prolongada y ensayos de copias o reinstalación fuera del AVD quedan como deuda aceptada I02.

### T-025 — ML07 — Optimización y registro

- **ID:** T-025
- **Assignee/Machine:** A
- **Ficha de origen:** [ML07](docs/gobierno/tareas/ML07.md) · F05 · P2
- **Objetivo:** Comparar candidatos optimizados en ARM64 y preparar su registro, activación y reversión con evidencia.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/weak_onnx.py`, `packages/agenda_nlu/src/agenda_nlu/int8_turn.py`, `packages/agenda_nlu/src/agenda_nlu/cpu_benchmark.py`, `packages/agenda_nlu/src/agenda_nlu/compact_benchmark.py`, `packages/agenda_nlu/tests/test_weak_onnx.py` (derivado de ficha ML07).
- **Rutas ratificadas del módulo:** `packages/agenda_nlu/src/agenda_nlu/artifact_manifest.py`, `packages/agenda_nlu/src/agenda_nlu/artifact_registry.py` y tests homónimos con prefijo `test_` en `packages/agenda_nlu/tests/`. Metadatos y registro local ficticio, sin pesos o carga S3.
- **Dependencias:** T-024 (ML06)
- **Condiciones de la ficha:** Compatibilidad reproducible local o emulada, activación y retorno simulados. Compatibilidad y activación en infraestructura real quedan como deuda I02/I03.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09, G10, G12) Candidato seleccionado por IA con evidencia, registro local con contrato S3 privado simulado, últimas tres versiones y activo/rollback protegidos, reserva RAM 20%. Acceso real a S3 y presupuesto de cuenta quedan como deuda I02.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high).
- **Estado:** DONE · PR #87, squash 3ecd23a. FP32 seleccionado para la referencia local.
- **Registro local.** `65787ef` verifica manifiesto y huellas, activación y rollback explícitos y retención de tres versiones más activa y retorno. Pruebas Python de `test_artifact*.py` PASS 10/10. El almacenamiento y principal son simulados.
- **Artefactos y paridad.** `e78d0f5` reproduce BigRU ML06 semilla 101 con desarrollo LF autenticado y mide solo 139 casos de validación. FP32 `f453032866f895ba7cd845c67b09c9a025965c7d4c175f24b8354e6b52ab9ab8` se exportó dos veces con la misma huella. Linux aarch64 emulado en QEMU 10.2.1, Python 3.12.16 y ORT 1.32.0 CPU. Fixture `807f5157066f8497bad4bb6055e57f7ed91da85626f2e62469690f147d40674b`. FP32 0/139 cambios de intención y BIO, error máximo 2,3842e-6. INT8 `7a965e13ff9692ae737f6c522760786f19bde53ca121b9cff4e5001c2db3c1ca`: cuatro secuencias con cambio BIO en ARM64 y cinco en Windows. FP16 dc6dffd5e04d1aedd6b302a4128b19bd4c8470aa101abf338ceba8093f84deb8: 0/139 cambios de intención, una secuencia con cambio BIO y error máximo 0,0052414 en ARM64 emulado. FP32 es la representación con paridad demostrada.
- **Recursos del proceso de ensayo.** Una muestra por secuencia después de recalentar, sin base ni otros servicios: FP32 p50/p95/p99 18,04/26,12/27,37 ms y RSS máximo 192.472 KiB; INT8 17,19/26,00/27,48 ms y 194.348 KiB; FP16 27,63/43,97/57,41 ms y 205.544 KiB. Simular carga, calentamiento, conmutación y retorno entre los FP32 de semillas 101 y 202 conservó paridad en los 139 casos de cada fase, con picos de 204.928 KiB inicial, 213.196 KiB en coexistencia y 221.324 KiB al volver. Incluye intérprete/emulación. La medición de ese proceso se limita a esa fase aislada. No se registraron pesos en Git/S3 ni se activó el candidato.
- **AP982–AP986. Ensayo local de pila mixta:** cgroup v2 de 2.147.483.648 bytes, muestreo cada 50 ms (472 muestras), swap deshabilitado, pico de 1.587.544.064 bytes y reserva mínima del 26,07 %. PostgreSQL 18.7 con 78 migraciones, Redis 8.0.5, Nginx, API Node 22 con heap viejo de 128 MiB, Vosk x86_64 y QEMU ARM64 para ONNX Runtime 1.32.0. 2.294 lecturas correctas con diez propietarios ficticios, p95 de agenda 20,01 ms y 944 operaciones Redis. El STT del repositorio procesó dos entradas ficticias de 60 s en aproximadamente 1,58 y 1,54 s, ambas con estado de revisión requerida. Conservó paridad FP32 en los 139 casos de validación durante inicio, coexistencia, conmutación y retorno. Cero swap y OOM. G4 y CI verdes.
- **Deuda I02/I03:** repetir con pila completa en ARM64 real, S3 privado, activación, costo y recuperación operativa. Los ensayos con Vosk en QEMU interrumpieron el candidato al caer por debajo del 20 % y no acreditan esa configuración. Mantener test y holdout cerrados.
- **Programación independiente:** 04 · Validar esquema local de manifiesto y digest con artefacto ficticio.
- **Rutas del corte:** `packages/agenda_nlu/src/agenda_nlu/artifact_manifest.py` (ruta futura), `packages/agenda_nlu/tests/test_artifact_manifest.py` (ruta futura).
- **Aceptación local:** Rechazar digest alterado y proteger versiones activa y de retorno. Sin subir objetos.
- **Integración y validación:** T-024 para optimizar candidato real. Medir ONNX, precisión y ARM, margen 20 % en sustitución. Activación y S3 separados.
- **Subtareas de la ficha**
  - ML07.01. Evaluar ONNX ARM64
  - ML07.02. comparar FP32 FP16 INT8
  - ML07.03. medir paridad/CPU/RAM
  - ML07.04. manifest/hash
  - ML07.05. plan de activación y rollback
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.

### T-024 — ML06 — Calibración y calidad

- **ID:** T-024
- **Assignee/Machine:** A
- **Ficha de origen:** [ML06](docs/gobierno/tareas/ML06.md) · F05 · P1
- **Objetivo:** Calibrar en validación, evaluar el rechazo seguro y medir el candidato por tipo de operación y riesgo.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/calibration_report.py`, `packages/agenda_nlu/src/agenda_nlu/family_calibration.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_probe.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_training.py`, `packages/agenda_nlu/src/agenda_nlu/validation_evaluation.py`, `packages/agenda_nlu/src/agenda_nlu/quality_report.py`, `packages/agenda_nlu/src/agenda_nlu/blind_evaluation.py`, `packages/agenda_nlu/tests/test_family_calibration.py` (derivado de ficha ML06).
- **Dependencias:** T-022 (ML04), T-023 (ML05), resultados de T-024a y T-024b
- **Condiciones de la ficha:** Umbrales, métricas y método de detección por evaluar.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09) Rechazo seguro, no contaminación, informe por intención/entidad/operación/riesgo sin umbrales inventados.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high).
- **Estado:** DONE · [PR #117](https://github.com/osbaldoXxC/angendaVirtual/pull/117), squash `a113a36`. Máquina A consolidó la propuesta, evaluación en validación y pruebas de rechazo seguro. Sin contaminación de test/holdout ni umbrales activados. ML06.04 y evaluación congelada ML06.05 quedan en I02.
- **Validación IA:** AP907 en propuesta T-024a [PR #113](https://github.com/osbaldoXxC/angendaVirtual/pull/113) (`a94d65e`); AP909/AP911 en evaluación T-024b [PR #115](https://github.com/osbaldoXxC/angendaVirtual/pull/115) (`07374b0`). Desarrollo LF y validación con huella, cinco semillas y cuatro puntos candidatos por método. Informe de validación SHA-256 `7d3229bdb1e1e57102174d0e5be8e8377ba37d040347b5df0cea1183a1f7cb94`. Test y holdout cerrados.
- **AP910 · Rechazo seguro.** En `2df1257`, Windows y Python 3.12/PyTorch CPU con `PYTHONUTF8=1`, las suites `test_scope_policy.py`, `test_text_turn.py`, `test_inference.py` y `test_family_calibration.py` de `python -B -m unittest discover -s packages/agenda_nlu/tests -p <suite>` registraron 37 PASS y una omitida porque necesita un modelo local activo. Los ensayos rechazan solicitudes ajenas al dominio antes de inferir, evitan una acción parcial en lotes mixtos y conservan aclaración para el contexto ambiguo. `pnpm exec vitest run apps/backend/tests/nlu-text-turn.test.ts apps/backend/tests/nlu-proposal-confirmation.test.ts` registró 20 PASS y 28 omitidas por condición de entorno. El flujo de propuesta y su confirmación backend se prueban de forma dirigida; integración real del transporte corresponde a T-026.
- **Límites y deuda I02.** Las métricas de rechazo, intención y entidades se limitan a etiquetas débiles y escenarios sintéticos. Se registran cohortes sin soporte y el efecto de BIO inválido. ML06.04 y evaluación congelada ML06.05 siguen en I02. Ningún umbral ni candidato queda activado.
- **Subtareas de la ficha**
  - ML06.01. Comparar detección desconocidos
  - ML06.02. calibrar en validación
  - ML06.03. medir por riesgo
  - ML06.04. validar umbrales con IA en I02
  - ML06.05. prueba congelada en I02 tras completar ML06.04
- Registrar resultados por riesgo y justificación técnica de umbrales. Los candidatos siguen pendientes de evidencia, sin activar modelos. Test y holdout quedan fuera de la calibración y de cualquier ajuste.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.

### T-024b — ML06 — Evaluación de la propuesta

- **ID:** T-024b
- **Assignee/Machine:** A
- **Ficha de origen:** [ML06](docs/gobierno/tareas/ML06.md) · hijo de T-024. Hereda sus restricciones y gates.
- **Objetivo:** ML06.03 y preparación de ML06.05. Evaluar la propuesta de T-024a en validación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/validation_evaluation.py`, `packages/agenda_nlu/src/agenda_nlu/quality_report.py`, `packages/agenda_nlu/src/agenda_nlu/blind_evaluation.py`, `packages/agenda_nlu/tests/test_family_calibration.py`.
- **Dependencias:** T-022 (ML04), T-023 (ML05), propuesta versionada de T-024a en la rama del módulo
- **Criterios de aceptación:** Registrar SHA de la propuesta y resultados por intención, entidad, operación y riesgo usando solo validación. Mantener test y holdout cerrados para este ticket. La evaluación congelada corresponde a I02 tras validar ML06.04 por IA. Prohibido ajustar umbrales con esas particiones.
- **Comando de verificación:** `pnpm verify` y comprobaciones de la ficha en el cierre del módulo.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high).
- **Lease:** `refs/heads/lease/T-024b` al reclamar.
- **Estado:** DONE · [PR #115](https://github.com/osbaldoXxC/angendaVirtual/pull/115), squash `07374b0`. Evaluación de validación en Máquina A. Reproducción de cinco semillas y desglose por intención, entidad, operación y riesgo. Rechazo por score y BIO inválido separados. Test y holdout permanecen cerrados. ML06.04 y evaluación congelada en I02.
- **Validación IA:** AP907 y AP911 en `5710948`. Cinco semillas de desarrollo. AP909 parcial: se reprodujeron los rechazos del conjunto conocido; el panel OOD se conserva separado en T-024a. ML06.04 y prueba congelada quedan en I02.
- **Propuesta y huellas SHA-256.** Propuesta Git `a94d65e9ba76a123d9253d8293d7bdf379a5d0e9`, desarrollo LF `a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a`, selección de validación `d7c29d10dd2ccaff299cbe5ae8b6235708e40061a2b71db68556889a019d5f08`, informe `7d3229bdb1e1e57102174d0e5be8e8377ba37d040347b5df0cea1183a1f7cb94`.
- **Comparación ilustrativa en 0,4.** Windows, Python 3.12 y PyTorch CPU. Orden de semillas 101, 202, 303, 404, 505. 1−máx conocido: rechazo por score 63/66/65/47/69 de 139, aceptación final 62/52/38/59/41. OOD explícito: rechazo por score 2/1/2/0/0 de 139, aceptación final 84/87/64/75/91. BIO inválido 54/51/74/64/48 de 139, abstención adicional cuando el score permite continuar. El informe desglosa intención, entidad, consulta/propuesta de mutación y riesgo cruzado con temporalidad. Entidad se mide solo en casos aceptados con BIO válido y denominadores explícitos; diálogo y aprobación carecen de soporte.
- **Reproducción.** Materializar el blob Git LF `ml/artifacts/weak/development-a35a9426d849bf11.jsonl`. Con `PYTHONPATH=packages/agenda_nlu/src`, ejecutar `python -B -m agenda_nlu.validation_evaluation --development-file <blob-lf> --development-sha256 a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a --proposal-sha a94d65e9ba76a123d9253d8293d7bdf379a5d0e9`. PASS cinco semillas y cuatro puntos por método. `python -B -m unittest discover -s packages/agenda_nlu/tests -p test_family_calibration.py` PASS 4/4.
- **Límites.** Resultado exploratorio con etiquetas débiles. Se reutiliza la misma validación para elegir época, calibrar y medir. Test y holdout permanecen cerrados. Los cuatro puntos siguen como candidatos y el modelo queda sin activar.

### T-024a — ML06 — Propuesta de umbrales y métricas

- **ID:** T-024a
- **Assignee/Machine:** A
- **Ficha de origen:** [ML06](docs/gobierno/tareas/ML06.md) · hijo de T-024. Hereda sus restricciones y gates.
- **Objetivo:** ML06.01–02 y propuesta de ML06.04. Comparar detección de desconocidos y calibrar solo en validación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/calibration_report.py`, `packages/agenda_nlu/src/agenda_nlu/family_calibration.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_probe.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_training.py`.
- **Dependencias:** T-022 (ML04), T-023 (ML05)
- **Criterios de aceptación:** Entregar propuesta versionada, métricas por riesgo, método y huella de validación. La revisión IA de ML06.04 en I02 no es un requisito previo para entregar la propuesta.
- **Comando de verificación:** `pnpm verify` y comprobaciones de la ficha en el cierre del módulo.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high).
- **Lease:** `refs/heads/lease/T-024a` al reclamar.
- **Estado:** DONE · [PR #113](https://github.com/osbaldoXxC/angendaVirtual/pull/113), squash `a94d65e`. Propuesta versionada en Máquina A. Cinco semillas, comparación de métodos, huellas de validación y panel OOD separado. T-024b evalúa la propuesta en validación. Test y holdout cerrados hasta la evaluación congelada en I02.
- **Validación IA:** sondeo final de cinco semillas tras integrar T-023. El preliminar `756123f` se conserva como antecedente. ML06.04 queda en I02.
- **Programación independiente:** 01/02 · Preparar comparación OOD y calibración preliminar no temporal con validación T-022.
- **Rutas del corte:** `packages/agenda_nlu/src/agenda_nlu/calibration_report.py`, `packages/agenda_nlu/src/agenda_nlu/family_calibration.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_probe.py`, `packages/agenda_nlu/src/agenda_nlu/rejection_training.py`.
- **Aceptación local:** Informe preliminar reproducible con hash de validación, sin tocar test ni reserva independiente.
- **Integración y validación:** Recalcular al incorporar T-023. La propuesta final requiere SHA en la rama padre. Los umbrales siguen candidatos.
- **Propuesta reproducible en `c058fcf`.** Recurrente desde cero, semillas 101/202/303/404/505; 1 071 ejemplos train, 139 conocidos de validación (131 temporales) y un panel sintético separado de 6 negativos OOD (3 temporales). La temperatura se ajusta solo en validación conocida y el panel OOD se usa como diagnóstico. La cohorte consulta aporta 58 ejemplos temporales, propuesta de mutación 73 temporales y 8 no temporales. Diálogo y aprobación de propietario carecen de soporte en este insumo. No se abrieron test ni holdout.
- **Referencias SHA-256.** Desarrollo versionado LF `a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a`, validación `d7c29d10dd2ccaff299cbe5ae8b6235708e40061a2b71db68556889a019d5f08`, panel `bb363184f4ac13febe57aa10727d7b8e6de7021830f8d289c4855395c3d113bf`, informe JSON `2f8668e9531780384cd25f42d40c9fc3b48766b517a329db7f6fb381544fd708`.
- **Resultados por umbral candidato.** Rango de las cinco semillas. Orden por columna: conocidos rechazados de 139 y OOD rechazados de 6, para cada método. En 0,4 el criterio 1−máx conocido rechazó 47–66/131 de la cohorte temporal conocida y 2–3/3 OOD temporales.

| Punto de comparación | 1−máx conocido: conocidos | 1−máx conocido: OOD | OOD explícito: conocidos | OOD explícito: OOD |
|---|---:|---:|---:|---:|
| 0,2 | 66–103 | 3–6 | 0–10 | 0–3 |
| 0,4 | 47–69 | 3–6 | 0–2 | 0–2 |
| 0,6 | 23–58 | 2–6 | 0 | 0–2 |
| 0,8 | 3–14 | 0–4 | 0 | 0 |

- **Reproducción.** Exportar el blob Git LF `ml/artifacts/weak/development-a35a9426d849bf11.jsonl` sin reinterpretar saltos de línea. Con `PYTHONPATH=packages/agenda_nlu/src` y PyTorch local, correr `python -B -m agenda_nlu.rejection_probe --development-file <blob-lf> --development-sha256 a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a`. PASS final de cinco semillas. El JSON contiene el desglose por riesgo y semilla.
- **Trazabilidad AP.** AP907 PASS en `c058fcf`, Windows y PyTorch CPU, comando de reproducción anterior y cinco semillas. AP909 parcial: aceptación OOD y rechazo de conocidos del panel exploratorio. AP911 parcial: cohortes de riesgo y temporalidad en este corte. El resto del desglose corresponde a T-024b. AP908 y AP914 esperan evaluación congelada y decisión técnica IA en I02.
- **Decisión técnica pendiente en I02.** Ambos métodos muestran compromisos distintos en esta muestra. La propuesta deja los cuatro puntos como candidatos para ML06.04. No hay umbral activado. La misma validación interviene en la selección de época, la calibración y la comparación. Las métricas son exploratorias. El panel OOD es conocido por desarrollo y ausente de la calibración, sin capacidad de acreditar la calidad del modelo ni las cohortes sin soporte. T-024b evalúa solo validación y la evaluación congelada queda en I02.

### T-014 — W02 — Web colaboración

- **ID:** T-014
- **Assignee/Machine:** A
- **Ficha de origen:** [W02](docs/gobierno/tareas/W02.md) · F04 · P1
- **Objetivo:** Completar bandejas, acuses, avisos, búsqueda y preferencias web, con revalidación y pruebas de accesibilidad.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/web/src/Collaboration*.tsx`, `apps/web/src/NotificationInbox.tsx`, `apps/web/src/SharedAcknowledge.tsx`, `apps/web/src/AppointmentSearch.tsx`, `apps/web/src/ReminderPreferences.tsx`, `apps/web/src/http.ts` (derivado de ficha W02).
- **Rutas ratificadas del módulo:** `apps/web/tests/collaboration/**`. Solo flujos E2E, fixtures y axe de colaboración.
- **Dependencias:** T-013 (W01), T-011 (A06), T-012 (A07)
- **Condiciones de la ficha:** Versiones estables vigentes, Safari real, auditoría de componentes.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) Playwright/axe-core, WCAG 2.2 AA manual, permisos y estados accesibles. Navegadores reales según alcance.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol.
- **Estado:** DONE · [PR #97](https://github.com/osbaldoXxC/angendaVirtual/pull/97), squash `7f3d81a`. W02 integrado en Máquina A. Se verificaron el teclado, los estados privados, la purga de resultados y el recorrido Edge con Express y PostgreSQL sintético. Axe pasó en tres regiones en es-MX y en-US. Axe en Edge y los recorridos automatizados de teclado son la evidencia IA de cierre. La evaluación manual completa WCAG 2.2 AA, la matriz de navegadores y lectores físicos y la cobertura agregada quedan como deuda aceptada en I02.
- **Programación independiente:** 01/05 · Estados vacíos, denegados y de error de bandeja con fixtures.
- **Rutas del corte:** `apps/web/src/NotificationInbox.tsx`, `apps/web/tests/collaboration/notification-inbox.test.tsx` (ruta futura).
- **Aceptación local:** No quedan datos al revocar. Operable con teclado y mensajes bilingües.
- **Integración y validación:** H3, contratos de W01/A06/A07, navegador real y axe. Reservar http.ts tras T-012.
- **Subtareas de la ficha**
  - W02.01. Bandejas y acuses
  - W02.02. avisos y búsqueda
  - W02.03. preferencias
  - W02.04. revalidación y errores
  - W02.05. E2E y axe-core
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- **Reserva:** Máquina A creó `refs/heads/lease/T-014` el 2026-12-16T05:48:32Z sobre `296c621a2c342dbe5028dc674e4575b6f2c7ba4c`. Git confirmó `[new branch]`.
- **Evidencia:** sobre `68e5f7f` (base `296c621`), `pnpm exec vitest run apps/web/tests/collaboration/notification-inbox.test.tsx` ejecutó cuatro casos PASS en Edge, es-MX y en-US. La bandeja distingue vacío, fallo y acceso denegado. Un 401 o 403 retira los avisos y detalles previos. Se verificaron navegación por teclado y estados anunciados con fixtures. AP1079 queda PARTIAL. Axe, validación manual integral, Safari real y contratos de integración están pendientes.
- **Evidencia IA independiente en Máquina A.** pnpm exec vitest run apps/web/tests/collaboration/actions.test.tsx: 2/2 en Edge sobre 67ce65a. Acuse reintenta con la misma revisión tras 503/409 y una escritura incierta de preferencias obliga a recargar. Las respuestas HTTP son sintéticas y el ensayo no otorga evidencia de autorización del servidor.


- **Validación IA de Máquina A · W02.01–05.** Edge 158 y axe-core 4.14.1, tarball fijado por SRI. Tres suites en apps/web/tests/collaboration PASS 8/8 en fc9b17a: teclado, estados de bandeja, reintento de acuse, preferencias, purga de búsqueda al perder alcance y auditoría axe de bandeja, acuse y preferencias es-MX/en-US. Un caso HTTP adicional PASS en 5ad540b con PostgreSQL 18.7 y 78 migraciones: detalle 200, revocación de vínculo 404 sin título y revocación de sesión 401 sin ID. Los casos Edge aíslan HTTP; la prueba SQL no abre el navegador. I02 deuda aceptada: matriz de navegadores, lectores físicos y validación agregada G05.
- **Integración W02 de Máquina A.** AGENDA_W02_E2E=1 sobre el config Vitest de colaboración, Edge 158 y PostgreSQL 18.7 (78 migraciones): PASS 1/1 en el flujo de bandeja con backend real y fixture de sesión sintética. Teclado abre el detalle, el router niega con 404 tras revocar vínculo y la vista retira el contenido. Tras revocar la sesión, 401 elimina avisos y llama al cierre del contenedor. El proxy de laboratorio limita las peticiones al router local. I02 conserva navegadores y lectores físicos, y G05 agregado.

### T-023 — ML05 — Motor temporal y diálogo

- **ID:** T-023
- **Assignee/Machine:** A
- **Ficha de origen:** [ML05](docs/gobierno/tareas/ML05.md) · F05 · P1
- **Objetivo:** Resolver el tiempo de forma determinista y gestionar aclaraciones, contexto y propuestas por cuenta, sesión y ámbito.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/spanish_dates.py`, `packages/agenda_nlu/src/agenda_nlu/spanish_times.py`, `packages/agenda_nlu/src/agenda_nlu/spanish_temporal.py`, `packages/agenda_nlu/src/agenda_nlu/temporal_*.py`, `packages/agenda_nlu/src/agenda_nlu/civil_context.py`, `packages/agenda_nlu/src/agenda_nlu/dialogue_turn.py`, `apps/backend/src/nlu-explicit-date.ts`, `apps/backend/src/nlu-proposal-turn.ts`, `packages/agenda_nlu/tests/test_spanish_temporal.py`, `packages/agenda_nlu/tests/test_temporal_features.py` (derivado de ficha ML05).
- **Rutas adicionales autorizadas por el propietario para ML05.03:** `apps/backend/src/nlu-text-turn.ts` y `apps/backend/src/nlu-running-job.ts`. Solo conexión del ciclo de contexto de 30 minutos por sesión y ámbito al anfitrión. Escritor único T-023 hasta integrar. El alcance restante de ML08 sigue en T-026.
- **Dependencias:** T-019 (ML01), T-010 (A05-T)
- **Condiciones de la ficha:** Una conversación activa por sesión. Medir límites y almacenamiento.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08, G09) No inventar fechas/citas, autorización de alternativas y separación por cuenta/sesión/ámbito.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · [PR #86](https://github.com/osbaldoXxC/angendaVirtual/pull/86), squash `bf9bf06`. ML05 local verificado: contexto interno por ámbito, TTL de 30 min, reintentos y revocación, con 9/9 integraciones PostgreSQL y 17/17 pruebas Python. Benchmark de RAM/Redis y propuesta de 32 turnos versionados. El transporte del cliente corresponde a T-026. G05 agregado y rendimiento operativo siguen en I02.
- **Programación independiente:** 01/02 · Interpretar expresiones españolas con reloj fijo y catálogo ML01.
- **Rutas del corte:** `packages/agenda_nlu/src/agenda_nlu/spanish_dates.py`, `packages/agenda_nlu/src/agenda_nlu/spanish_times.py`, `packages/agenda_nlu/tests/test_spanish_temporal.py`.
- **Integración por B:** ML05.01/02 · AP169/170/171/175/242/1113/1114. En spanish_dates.py, spanish_temporal.py y nlu-explicit-date.ts unificar fecha civil y aclaraciones con A05-T. Comparación entre Python y TypeScript en packages/agenda_nlu/tests/test_spanish_temporal.py y apps/backend/tests/nlu-temporal.test.ts. Escritor único B.
- **Contexto por B:** ML05.03 · AP976/977/979/991. En temporal_context.py y tests/test_spanish_temporal.py comprobar aislamiento por ámbito, cambio de día, reintentos y caducidad a 30 minutos con reloj fijo. Sin elegir almacenamiento.
- **Propuestas por B:** ML05.05 · AP401/404–407/457/980. En apps/backend/src/nlu-proposal-turn.ts invalidar el turno al perder la sesión y comprobar el plazo original al recibir respuestas tardías. En apps/backend/tests/nlu-proposal-turn.integration.test.ts probar sesiones distintas, revocación, concurrencia, reintento y expiración con PostgreSQL temporal. Sin modificar autenticación ni permisos.
- **Medición por B:** ML05.04 · AP987/988/991 parciales. En packages/agenda_nlu/src/agenda_nlu/temporal_context_benchmark.py comparar ventanas y dos representaciones de fechas en RAM con referencias sintéticas, correcciones, negaciones, cambio de ámbito y caducidad. Validar el protocolo en packages/agenda_nlu/tests/test_spanish_temporal.py. Sin Redis, datos privados ni elección de tecnología o límites.
- **ML05.01–03 · AP175, AP976/977/979, AP991, AP1113/1114**. En `packages/agenda_nlu/src/agenda_nlu/temporal_dialogue.py` y `packages/agenda_nlu/tests/test_spanish_temporal.py`, comprobar que la elección anterior de offset pierde vigencia si cambia la zona o la fecha civil de una referencia relativa. Conservar su validez dentro del mismo día y zona. Revalidar ambas horas sin ampliar la inactividad ni confirmar una cita. Sin conexiones ni almacenamiento nuevo.
- **Evidencia local B en `852f8e9` · AP175/976/977/979/991/1113–1114**. Los dos casos fallaron antes de corregir la propagación del offset al cambiar zona o fecha relativa. Los avisos de aclaración conservan la hora, piden una elección nueva si hay dos instantes y descartan las respuestas de la revisión anterior. La consulta conserva el plazo original. PASS 18 pruebas temporales Python y `pnpm verify` (238 Vitest, 32 omitidas, 19 Node) sobre la base `839766b`. El conflicto de TASKS se resolvió conservando todas las demás fichas. Pendientes la comparación Redis/RAM, la validación integral del diálogo y G4.
- **Aceptación local:** Devolver ambigüedad sin inventar zona, fecha ni identificador.
- **Integración y validación:** Aplicar H2/H6 con T-019 y T-010 para resolver equivalencia temporal. Medir contexto antes de integrar el diálogo.
- **Subtareas de la ficha**
  - ML05.01. Resolución temporal determinista
  - ML05.02. ambigüedad
  - ML05.03. contexto 30 min
  - ML05.04. comparar Redis/RAM y límite turnos
  - ML05.05. propuestas 5 min
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- **Validación IA en Máquina A · AP976–979/AP991.** PostgreSQL 18.7 sintético, nlu-proposal-turn.integration.test.ts: 9/9 PASS en 4d8ca87. Caduca en 30 minutos incluso al refrescar el token, rechaza sesión y revisión de vínculo ajenas, no renueva un reintento idéntico y descarta respuestas tras revocación. Dos trabajos NLU admitidos por separado probaron la entrega de una propuesta revisable tras corregir la instrucción completa. Un contexto activo por sesión en RAM sin guardar texto ni recuperar historial. El transporte público conserva sus llamadas de una sola instrucción; la continuación es un contrato interno del anfitrión. AP990 ensayó Redis 8.0.5/RAM aislados con 16 operaciones, ocho rechazos por ámbito y TTL por opción; huella 13fbd14ba58dcfaee44bc920bc3490f75c3eca4ddd38e979907a262aaa1e899c. El p95 Redis incluye iniciar redis-cli por operación.

- **Cobertura dirigida de integración.** 9/9 PASS con PostgreSQL sintético, incluidas respuestas tardías al cruzar el vencimiento durante la inferencia. V8 de nlu-text-turn, nlu-running-job y nlu-proposal-turn: 196/262 líneas, 30/36 funciones, 158/263 ramas, 209/294 sentencias. G05 agregado queda PARTIAL y se consolida en I02.
- **Propuesta ML05.04 para ML08/I02.** En 96 diálogos sintéticos Windows AMD64/Python 3.12.4, las ventanas 4/8/16/32 conservaron 320/384/448/480 referencias esperadas, con 160/96/32/0 ausencias y 0 fallos críticos por representación. Con 32, el modelo compacto retuvo 775706 bytes frente a 1608208 de la representación completa; p95 local 43,27 y 21,73 μs respectivamente. Huella `979373bb82dcefa04d430db8a65be5b2bc267293089010170927c05cc0dbff5d`. Proponer 32 con representación compacta para repetir al integrar el cliente y las referencias históricas, condicionado a evidencia de coste y exactitud. El anfitrión local retiene solo la aclaración vigente y pide reenviar la instrucción completa. No se fija un límite de producto con este ensayo.

### T-012 — A07 — Caché y revalidación

- **ID:** T-012
- **Assignee/Machine:** A
- **Ficha de origen:** [A07](docs/gobierno/tareas/A07.md) · F03 · P1
- **Objetivo:** Completar claves, ETag, invalidación y revalidación en clientes, con degradación segura ante fallos de Redis.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/owned-agenda-http.ts`, `apps/backend/src/timed-appointment-http.ts`, `apps/web/src/http.ts`, `apps/web/src/private-web-transport.mjs` (derivado de ficha A07).
- **Rutas ratificadas del módulo:** `apps/backend/src/cache/agenda-keys.ts`, `apps/backend/src/cache/redis-adapter.ts` y `apps/backend/tests/cache-*.test.ts`. Solo caché revalidada. Ninguna autoridad de permisos ni cola ML.
- **Contratos compartidos por confirmar:** Comprobar si la revalidación afecta tipos exportados en `packages/**` o la composición HTTP.
- **Dependencias:** T-011 (A06)
- **Condiciones de la ficha:** TTL/claves, matriz de degradación y pruebas de atomicidad.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G10) 200/304 autorizados, permisos revocados nunca leídos de caché, fallo Redis no omite seguridad.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Corte independiente A07.01/05 de B (AP59, AP80, AP119, AP688)**. En `apps/backend/src/cache/redis-adapter.ts` agrupar solo lecturas simultáneas de la misma clave y revalidar por solicitante. Ante fallo o ausencia, exigir una lectura autorizada de la fuente con la misma revisión. Probar concurrencia, aislamiento y degradación en `apps/backend/tests/cache-revalidation.test.ts`. Sin conectar Redis, 304 ni el transporte compartido.
- **Evidencia local B en 5e46250**. Windows, `vitest run apps/backend/tests/cache-revalidation.test.ts` PASS 7/7, comprobación TypeScript dirigida y `pnpm verify` PASS. Lecturas simultáneas aisladas y descarte tras cambio de sesión, vínculo o revisión incluso con caída simulada de caché. Integración bloqueada por T-011, Redis real y 304 autorizado.
- **A07.01/05 · AP80, AP457, AP688, AP1190**. En `apps/backend/src/cache/redis-adapter.ts` acotar espera y tamaño cuando el lector tenga límites configurados. Probar lecturas tardías y cancelación en `apps/backend/tests/cache-revalidation.test.ts`, y aislamiento por sesión, cambios de revisión y revocación con PostgreSQL en `apps/backend/tests/cache-authorization.integration.test.ts`. No activar Redis ni alterar el transporte, los permisos o la integración de A06.
- **Evidencia local B en 9d1e755**. Windows. `vitest run apps/backend/tests/cache-revalidation.test.ts` PASS 9/9, cobertura funcional de timeout, bytes UTF-8 y descarte de lecturas tardías. Con PostgreSQL temporal, `vitest run --config apps/backend/vitest.integration.config.mjs` sobre cache-authorization y rpo-agenda-boundary PASS 4/4. Aislamiento por sesión, cambio de revisión, caída de caché simulada y revocación. El detalle de cita propio ya verifica 200/304, acceso ajeno 404 y sesión revocada 401. TypeScript dirigido y `pnpm verify` PASS. Pendientes T-011, Redis real y revalidación integrada del resto de representaciones.
- **Estado:** DONE · [PR #95](https://github.com/osbaldoXxC/angendaVirtual/pull/95), squash `c3ad6bd`. A07 local verificado con PostgreSQL sintético y Redis aislado: 6/6. Verify 252 Vitest y 20 Node, CI quality/windows-security y revisión G4 PASS. HTTP propio con 200/304 autorizado y pruebas de acceso compartido sin 304 y revocación. Redis real probó degradación a SQL. La ruta normal sigue en PostgreSQL. I02 conserva carga y matriz cruzada de clientes.
- **Programación independiente:** 01/05 · Claves de caché por identidad y matriz de degradación sin Redis real.
- **Rutas del corte:** `apps/backend/src/cache/agenda-keys.ts` (ruta futura), `apps/backend/src/cache/redis-adapter.ts` (ruta futura).
- **Ampliación local de B:** A07.01/05 · AP688. Simular cambio de permisos, revocación y caída de la autoridad mientras se espera una lectura de caché. Revalidar antes de devolver un acierto en apps/backend/src/cache/redis-adapter.ts y probar en apps/backend/tests/cache-revalidation.test.ts, dentro de las rutas ratificadas. Sin Redis real, HTTP ni cambios de seguridad.
- **Aceptación local:** Los cambios de sesión, representación o vínculo no comparten clave. Fallo no concede lectura.
- **Integración y validación:** T-011 fija invalidaciones. Integrar 304 solo tras autorización, sin competir con A05 en rutas HTTP ni W02 en transporte.
- **Subtareas de la ficha**
  - A07.01. Claves por alcance
  - A07.02. ETag tras auth
  - A07.03. invalidación por versión
  - A07.04. revalidación clientes
  - A07.05. degradación Redis
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- **Validación IA de Máquina A · AP80, AP457, AP688, AP1190.** PostgreSQL 18.7 y Redis 8.0.5 aislados, cache-authorization.integration.test.ts: 6/6 PASS en ebab366. El calendario y detalle propios emiten 304 solo con sesión y representación vigentes. El navegador reintenta un 304 sin snapshot en calendar-navigation.test.cjs. El detalle compartido ignora el condicional y retorna 404 vacío al revocar el vínculo con la sesión aún válida. La caché Redis de laboratorio separa revisiones, cae a SQL con un error real de Redis y rehúsa acceder tras revocar. El backend ordinario conserva SQL hasta medir beneficio y disponer de revisiones durables para otras representaciones. I02 deuda aceptada: carga k6/ARM64 y matriz cruzada de clientes.

### T-027 — ML09 — STT autoalojado

- **ID:** T-027
- **Assignee/Machine:** A
- **Ficha de origen:** [ML09](docs/gobierno/tareas/ML09.md) · F05 · P1
- **Objetivo:** Evaluar e integrar el STT autoalojado con buffers en memoria y revisión de transcripciones.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/stt_benchmark.py`, `packages/agenda_nlu/src/agenda_nlu/stt_turn.py`, `packages/agenda_nlu/src/agenda_nlu/voice_stream.py`, `packages/agenda_nlu/src/agenda_nlu/transcription_review.py`, `apps/backend/src/stt-python-worker.ts`, `apps/backend/src/stt-running-job.ts`, `packages/agenda_nlu/tests/test_stt_benchmark.py`, `packages/agenda_nlu/tests/test_stt_turn.py` (derivado de ficha ML09).
- **Dependencias:** T-019 (ML01), T-015 (M01)
- **Condiciones de la ficha:** Motor, formatos, buffers, normalización y compatibilidad medidos.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09, G10) Máximo 60 s/10 MB, audio no persistido, eliminación inmediata, incertidumbre requiere aclaración y cancelación segura.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE · [PR #90](https://github.com/osbaldoXxC/angendaVirtual/pull/90), squash `acc7864`. ML09 integrado con Python, PostgreSQL y Vosk local. 243 Vitest, 20 Node, 15 integraciones STT y 16 pruebas Python PASS. Se comprobaron límites, borrado de audio en RAM y revisión sensible a revocación. I02 conserva captura, formatos y accesibilidad de dispositivos, ruido y rendimiento en ARM64.
- **Antecedente del corte parcial:** El ensayo de T-015 en emulador Android 14 habilitó la integración STT local con datos ficticios. Máquina A retomó la rama, el PR #90 y el lease y conservó el trabajo anterior.
- **Integración local de B:** ML09.04/05 · AP414/781/808/1164/1165. En apps/backend/src/stt-running-job.ts cortar el flujo al revocar y rechazar respuestas tardías. Rutas adicionales exclusivas de STT dentro del módulo para el ensayo local de 2cb8e10: apps/mobile/src/stt/mobile-stt-session.ts y apps/backend/tests/stt-mobile-session.integration.test.ts. Componer la sesión de T-015 sin editarla. Datos sintéticos, prueba de cancelación y revisión en RAM. Sin activar micrófono, permisos, transporte real ni cambios de seguridad.
- **Programación independiente:** 04 · Admisión y limpieza de flujos de bytes sintéticos sin micrófono.
- **Rutas del corte:** `packages/agenda_nlu/src/agenda_nlu/voice_stream.py`, `packages/agenda_nlu/tests/test_stt_turn.py`.
- **Ampliación local de B en las mismas rutas:** ML09.04 · AP781/AP808. Cancelación durante construcción y reconocimiento, cierre del iterador real y limpieza ante errores. Pruebas con WAV y reconocedor ficticios, sin captura ni transporte.
- **Aceptación local:** Rechazar exceso de bytes o duración sin persistir audio ni dejar buffers al cancelar.
- **Integración y validación:** H6. El [ensayo M01.03–04](docs/operacion/t015-dispositivos.md) en API 34 cubre la entrada local. La prueba sintética en PostgreSQL con Vosk verifica límites, lock, cancelación y descarte de resultados tardíos. I02 conserva captura física, formatos nativos, permisos, G08 de dispositivo y carga ARM64.
- **Subtareas de la ficha**
  - ML09.01. Evaluar Vosk español/ARM64
  - ML09.02. formatos compatibles
  - ML09.03. normalización
  - ML09.04. streaming y buffers
  - ML09.05. revisión de transcripción
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- **Validación IA en Máquina A · ML09.01–05.** Windows AMD64, PostgreSQL 18.7 sintético y Vosk 0.3.45/modelo español 0.42. `python -B -m unittest discover -s packages/agenda_nlu/tests -p 'test_stt*.py'` con PYTHONPATH del paquete: 13/13 PASS en `eccae96`. `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs --no-file-parallelism apps/backend/tests/stt-mobile-session.integration.test.ts` con PostgreSQL aislado y AGENDA_STT_SYNTHETIC_LAB: 15/15 PASS en el árbol de código de `2b8e405`, incluida la transcripción real de un enunciado ficticio solo para revisión. La suite ejercita sesión, cancelación, revocación, carga tardía y descarte de revisión sin almacenamiento durable.
- **Medición local de Vosk.** Dos enunciados sintéticos y voz SAPI española, PCM16 mono de 22 050 Hz normalizado a 16 000 Hz. Muestras de 3,214 y 3,014 segundos, WER/CER 0 para estas muestras y para la segunda al 10 % de volumen. El silencio equivalente devolvió unavailable sin revisión. Una voz sintética en Windows AMD64: no acredita calidad general ni ARM64. I02 deuda aceptada: permisos y formatos de captura nativos, variedad de voz/ruido, accesibilidad física y carga de ARM64 de destino. Sin audio real, retención ni despliegue.
- **Repetición sobre A06 integrado.** Prisma generate/validate y 78 migraciones aplicadas en PostgreSQL 18.7 sintético. La suite local con Vosk pasó 15/15 sobre `194e805`. La fusión del PR quedó registrada en este cierre de la Orquesta.

### T-011 — A06 — Colaboración y avisos

- **ID:** T-011
- **Assignee/Machine:** A
- **Ficha de origen:** [A06](docs/gobierno/tareas/A06.md) · F03 · P0
- **Objetivo:** Completar la delegación, los acuses y las solicitudes sobre citas, con aprobación transaccional y avisos sujetos a consentimiento y revocación.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/appointment-assignment*.ts`, `apps/backend/src/appointment-change-requests*.ts`, `apps/backend/src/appointment-comments*.ts`, `apps/backend/src/appointment-completion.ts`, `apps/backend/src/appointment-privacy.ts`, `apps/backend/src/assigned-agenda*.ts`, `apps/backend/src/collaboration-queries.ts`, `apps/backend/src/delegated-*-create.ts`, `apps/backend/src/reminder-*.ts`, `apps/backend/src/push-devices*.ts` (derivado de ficha A06).
- **Contratos compartidos por confirmar:** Comprobar si las asignaciones, el outbox o los endpoints requieren Prisma o `apps/backend/src/application-http.ts`.
- **Dependencias:** T-009 (A05), T-010 (A05-T)
- **Condiciones de la ficha:** Contratos de estados, reintentos de entrega y reglas residuales OP06.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07) Asistente no muta cita existente sin dueño original, carreras no duplican, acuses por versión, avisos revocados no se envían.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Ampliación A06 de B (AP46, AP47, AP1120, AP1121, AP1191)**. Unificar la admisión de acuse, finalización y configuración de avisos en `apps/backend/src/{assignment-acknowledgments,assignment-completion,assignment-reminder-confirmation,general-reminder-preferences,initial-reminder-batch,collaboration-mutation}.ts`. Validar transacciones, reintentos y denegaciones en `apps/backend/tests/collaboration-rpo.integration.test.ts` y `apps/backend/tests/collaboration-custody-fixture.ts`. Solo PostgreSQL aislado con firmas sintéticas, sin atribuir recuperación ni entrega real.
- **A06.03 de B (AP47, AP1091, AP1101, AP1106, AP1191)**. En `apps/backend/src/approval-challenges.ts` conectar únicamente la transacción de aprobación al control de escritura existente y verificarla en `apps/backend/tests/collaboration-rpo.integration.test.ts`. Conservar el contador de intentos fallidos, las condiciones OTP y el contrato público sin modificar configuración de seguridad.
- **Evidencia local B en 01332a4**. Windows, PostgreSQL temporal, Vitest de colaboración y pendientes con `AGENDA_TEST_PREPARED=1` PASS 28/28. PREPARE y COMMIT reales con custodio sintético. Acuse idempotente, aprobación única, reintento, vínculo revocado, límites de 179 y 180 segundos y cinco errores (AP459, AP461–463). Typecheck de pruebas, ESLint y `pnpm verify` PASS. No acredita archivo WAL, proveedor externo ni recuperación.
- **Pruebas A06 adicionales (AP46, AP138, AP1120, AP1194)**. En `apps/backend/tests/collaboration-rpo.integration.test.ts` verificar con firmas sintéticas los flujos positivos de lote, confirmación, deduplicación, acuse y cierre con cancelación de avisos. Sin despacho.
- **Evidencia local B en 18497d2**. Windows y PostgreSQL temporal con firmas sintéticas, `vitest run --config apps/backend/vitest.integration.config.mjs --no-file-parallelism --coverage` sobre collaboration-rpo, reminder-pending, agenda-rpo-rollback y rpo-agenda-boundary PASS 45/45. Lote inicial y decisiones CONFIGURE, KEEP y NONE sin duplicados, protección ante horario cambiado y cancelación al cerrar. Cobertura dirigida de líneas 82,83 % (439/530), ramas 67,02 %. No acredita el gate global. TypeScript dirigido, ESLint y `pnpm verify` PASS.
- **A06.05 · AP1170–1172, AP1194–1196 y AP457**. En `apps/backend/src/reminder-worker.ts` revalidar un destino push concreto contra el registro consentido y la sesión de la reserva. Verificar en `apps/backend/tests/collaboration-rpo.integration.test.ts` registro ficticio, retirada, reintento obsoleto y entrega incierta con PostgreSQL aislado. No modificar la reserva interna, el esquema, la configuración ni el despacho OP06.
- **Evidencia local B en f1ae381**. Windows y PostgreSQL temporal. Vitest en collaboration-rpo, reminder-pending, agenda-rpo-rollback y rpo-agenda-boundary PASS 46/46 con firmas sintéticas. Retiro de un consentimiento sin afectar al otro dispositivo, borrado de datos del token, reintento obsoleto bloqueado, reserva anterior sin acceso al nuevo registro y entrega incierta sin segundo intento. Cobertura dirigida de reminder-worker y push-devices de 91,96 % de líneas y 83,2 % de ramas. TypeScript de pruebas, ESLint y `pnpm verify` PASS. OP06 y custodia externa pendientes.
- **A06.03 · AP1106, AP1191**. Verificar aprobación frente a retirada de la misma solicitud en ambos órdenes, con un PREPARE real retenido y custodia sintética. Alcance de B limitado a `apps/backend/tests/collaboration-custody-fixture.ts` y `apps/backend/tests/collaboration-rpo.integration.test.ts`. Comprobar reintentos, versión, recibos y aviso único. Sin tocar la autoridad de escritura ni el despacho.
- **Evidencia local B en c16a3c2**. Windows y PostgreSQL temporal, `pnpm verify`, TypeScript y ESLint dirigidos PASS. Vitest con `--config apps/backend/vitest.integration.config.mjs --no-file-parallelism --coverage` y `AGENDA_TEST_PREPARED=1` en collaboration-rpo, reminder-pending, agenda-rpo-rollback y rpo-agenda-boundary PASS 48/48. Con PREPARE real y firmas sintéticas, el segundo escritor no obtuvo admisión. Tras confirmar y reintentar hubo una sola resolución, una notificación y una entrada de outbox en ambos órdenes. Solo la aprobación generó recibo y nueva versión. Sin envío externo.
- **A06.05 · AP1193–1196 · decisión de producto OP06 del 17-12-2026**. Si la entrega es incierta, solo se admite considerar un reintento de un aviso vigente con la clave original y garantía de deduplicación del proveedor para esa misma clave. En `apps/backend/src/reminder-worker.ts` reevaluar elegibilidad sin enviar ni reservar de nuevo. Probar con PostgreSQL y garantía sintética en `apps/backend/tests/collaboration-rpo.integration.test.ts`. Sin asumir garantía de Expo ni cambiar persistencia.
- **Evidencia local B en 8f6972c**. Windows y PostgreSQL temporal, `pnpm verify`, Prettier, TypeScript y ESLint dirigidos PASS. Cuatro suites Vitest de integración con `AGENDA_TEST_PREPARED=1` PASS 48/48. Cobertura de `reminder-worker.ts` del 90,62 % de líneas y 85,12 % de ramas en esas suites. La comprobación de reintento deniega sin garantía válida para la clave y el intento originales, o si cambian destino, autorización o vigencia. Prueba con proveedor sintético. No habilita despacho, no renueva reservas y no altera el intento.
- **A06.05 · OP06, AP172/175/218 y AP1193–1196 · decisión del propietario**. En recuperación, registrar como vencido todo aviso cuya hora sea anterior o igual al reloj, incluso con cita futura, sin reenvío. Para citas sin hora exigir una hora individual sobre la fecha civil inicial y la zona de la cita. Si la entrega es incierta, solo considerar un reintento vigente bajo garantía de deduplicación con la clave original. Sin garantía no se reintenta. B conecta el cálculo de A05-T en `apps/backend/src/reminder-service.ts` y prueba las fronteras en `apps/backend/tests/reminder-classification.test.ts`. Solo reconciliación local, sin transporte ni cambios de esquema.
- **Evidencia local B en f1932fe**. Windows. `pnpm exec vitest run --coverage apps/backend/tests/reminder-classification.test.ts apps/backend/tests/civil-series.test.ts` PASS 13/13. V8, 45/45 sentencias y 38/38 ramas en las cuatro funciones de clasificación y reconciliación, sin extrapolar al módulo. Comprobados límite exacto, fecha inicial, hora individual, cambio de horario, revocación y duplicados. `pnpm verify`, TypeScript y ESLint dirigidos PASS. Cuatro suites de integración sobre PostgreSQL temporal con firmas sintéticas PASS 48/48. La clasificación civil es local, sin guardado ni envío real.
- **A06.05 · integración de T-011a · AP172/175/218, AP1193–1196**. En `apps/backend/src/reminder-civil.ts` implementar registro confirmado, consulta, vencimiento y cancelación del propietario con protección de escritura y límite de 20. Integrar en `apps/backend/src/reminder-http.ts` manteniendo la frontera existente. En `apps/backend/src/reminder-worker.ts` contrastar los reintentos con la evidencia persistida. Probar en `apps/backend/tests/reminder-civil.integration.test.ts` y `apps/backend/tests/collaboration-rpo.integration.test.ts` con firmas sintéticas y PostgreSQL temporal. Sin despacho.
- **Evidencia local B en 4317fda**. T-011a (`966ce9d`) consolidado en el padre. Windows, PostgreSQL temporal, `pnpm verify`, Prettier, TypeScript y ESLint dirigidos PASS. Vitest con `--config apps/backend/vitest.integration.config.mjs --no-file-parallelism --coverage` en reminder-storage, reminder-civil, reminder-pending, collaboration-rpo, agenda-rpo-rollback y rpo-agenda-boundary PASS 53/53. En reminder-civil.ts se cubrieron 94,38 % de líneas y 84,41 % de ramas. API del propietario, pruebas OPTIONS, sesiones, cancelación, 20 avisos, hora repetida, cambios de revisión, vencimiento sin reenvío y clave original por destino. Las firmas fueron sintéticas. Sin ejecución productiva ni envío real.
- **A06.05 · integración CI de T-011a**. En `apps/backend/tests/reminder-storage.integration.test.ts` y `apps/backend/tests/reminder-civil.integration.test.ts` admitir la URL de PostgreSQL del entorno sintético del workflow, solo sin parámetros o con `?schema=public` exacto. Mantener exclusión de hosts remotos, otras bases y demás parámetros. Sin cambiar la configuración de CI.
- **Evidencia local B en c935254**. Tras reproducir la configuración del control de calidad en PostgreSQL temporal con `?schema=public`, Vitest `--config vitest.full-coverage.config.mjs --coverage` PASS 44/44 archivos, 301 casos aprobados y 13 omitidos por configuración. Cobertura global de líneas del 9,38 % en esta ejecución, distinta de la dirigida del módulo. Prettier y `pnpm verify` PASS. No se alteró el workflow ni se omitieron pruebas adicionales.
- **A06.05 · B · laboratorio de entrega sobre eb17c1a (AP138, AP218, AP457, AP1170–1172, AP1193–1196)**. En `apps/backend/src/reminder-worker.ts`, `apps/backend/src/reminder-civil.ts` y `apps/backend/src/reminder-delivery.ts` conectar el primer intento en vivo a un transporte inyectado con marca durable, RPO y revalidación de sesión, destino, preferencias, revisión y consentimiento. En `apps/backend/tests/reminder-delivery.integration.test.ts` probar PostgreSQL efímero, firmas sintéticas, adaptador Expo con fetch sustituido, carreras y resultados inciertos. G01–07 solo en este alcance. Sin despacho de recuperación, credenciales reales, red externa, cambios de esquema ni arranque de producción. G11–13 y dispositivos reales fuera del laboratorio.
- **Evidencia local B en e57d51f**. Windows y PostgreSQL temporal con migraciones, transacciones preparadas y custodia sintética. `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs --no-file-parallelism --coverage` con `AGENDA_TEST_PREPARED=1` en reminder-delivery, reminder-civil, reminder-storage, reminder-pending, collaboration-rpo, agenda-rpo-rollback y rpo-agenda-boundary PASS 61/61. V8 en los tres archivos de implementación del corte, 236/250 líneas, 37/37 funciones, 262/294 sentencias y 285/325 ramas. `pnpm verify` PASS (242 Vitest aprobadas, 30 omitidas y 5 Node aprobadas). Sin extrapolar a G05 global.
- **Límites del ensayo A06.05**. Solo en pruebas, el planificador sintético se arma antes del vencimiento y debe invalidar la señal ante pérdida del turno o recuperación. Sin tolerancia de retraso definida. El primer intento queda marcado como incierto antes del transporte. Se verificó la marca desde otra conexión, una única llamada entre dos workers, sesión y consentimiento retirados y supresión por silencio. La aceptación de un ticket ficticio no acredita recepción. Sin reenvío automático. Quedan pendientes el planificador operativo, la fuente de silencio, resolución protegida del destino, tickets y receipts durables, garantía de proveedor y pruebas en dispositivos. Despacho de producción deshabilitado.
- **A06.05 · AP1189 y AP1192–1196**. Añadir `apps/backend/tests/reminder-pitr.py` para reproducir la recuperación puntual de avisos con PostgreSQL 18 efímero, pérdida de WAL, revocación y reconciliación de estados. Solo datos sintéticos y puertos de loopback. Ensayo del módulo separado de la acreditación de custodia externa y G11.
- **Ensayo B en `b851cc5`**. Windows, PostgreSQL 18.7, `python tests/reminder-pitr.py --pg-bin <bin> --custody-dir <laboratorio>` desde `apps/backend`, 77 migraciones. PASS local en el mismo volumen, `pg_verifybackup`, `pg_waldump`, marcador `a06_852ee1e8428310d3`, LSN `0/300F610`, segmento 3. Sin ese WAL rechazó el arranque. Con él reprodujo cuatro avisos, la clave incierta y la revocación sin la escritura posterior. Reconciliación idempotente con custodia sintética, una expiración, una cancelación, un incierto y un pendiente. Sin custodia denegó la escritura. `pnpm verify` PASS (242 Vitest, 30 omitidas y 5 Node). Pendiente ensayo independiente en A y G11 operativo. Sin producción ni datos reales.
- **A06.05 · AP457, AP1170–1172 y AP1194–1196**. En `apps/backend/src/reminder-delivery.ts`, `apps/backend/src/reminder-worker.ts` y `apps/backend/tests/reminder-delivery.integration.test.ts` vincular el transporte de laboratorio al destino protegido del registro bajo bloqueo, comprobar el consentimiento y la integridad contra el comprobante registrado y probar el transporte con receptor HTTP local. Sin arranque automático, acceso de proveedor real, cambios de esquema o configuración de seguridad ni reenvío.
- **Evidencia local B en `7d6f214`**. A06.05. Windows, PostgreSQL 18.7 temporal, `vitest run --config apps/backend/vitest.integration.config.mjs --no-file-parallelism` dirigido a siete suites de avisos y recuperación, 65/65 PASS con custodia sintética. Cobertura V8 de reminder-civil, reminder-delivery y reminder-worker, 263/279 líneas, 41/41 funciones, 309/353 ramas y 291/326 sentencias. Transporte Expo con receptor HTTP en loopback. Envío neutro al dispositivo registrado correcto, comprobante y token verificados bajo bloqueo, consulta del recibo por el identificador devuelto después del commit y cero reenvíos al perderlo. Claves, comprobante, ciphertext y etiqueta alterados bloquean el efecto. TypeScript estricto con suite, Prettier y `pnpm verify` PASS (242 Vitest, 30 omitidas y 5 Node). Sigue sin habilitarse el proveedor real. El planificador y los silencios son de prueba. La consulta puntual no acredita almacenamiento durable de tickets o recibos, entrega humana ni G11.
- **A06.05 · recuperación entre equipos · AP1189, AP1192–1196**. En `apps/backend/tests/reminder-pitr.py` separar la creación de la copia y el WAL ficticios de la restauración. Verificar el comprobante por SHA-256 y el manifiesto PostgreSQL, reponer una contraseña efímera antes de admitir conexiones de prueba y comprobar que el destino utiliza exclusivamente la copia recibida. Sin transferencias automáticas ni datos reales. A registra el entorno y resultado independiente.
- **Evidencia de B en `888d311` · AP1189 y AP1192–1196**. Windows, PostgreSQL 18.7 y 77 migraciones. PASS en el ensayo combinado y en exportación y restauración separadas en B. La restauración usó una copia de entrada después de detener el origen y retirar la primera copia. SHA-256 incorrecto y WAL ausente rechazados. PostgreSQL rechazó las conexiones durante la restauración y se cambió la contraseña ficticia antes de admitir consultas. Instantánea y revocación conservadas. Uno vencido, uno cancelado, uno incierto y uno pendiente. Sin custodia se rechazó la escritura. `pnpm verify` PASS con 242 Vitest, 30 omitidas y 5 Node. Aún falta ejecutar el mismo procedimiento en A con almacenamiento independiente.
- **Estado:** DONE · A06 integrado por [PR #94](https://github.com/osbaldoXxC/angendaVirtual/pull/94), squash `b72892e`. Verify 243 Vitest y 20 Node PASS, CI quality/windows-security PASS, revisión G4 y 67 pruebas en PostgreSQL sintético. Recibos durables, reconsulta sin reenvío y recuperación local verificados. I02/I03 conservan custodia externa, calendario operativo, silencios y entrega real.
- **Programación independiente:** 05 · Clasificar vencimiento y destinatarios de avisos ficticios sin despacho.
- **Rutas del corte:** `apps/backend/src/reminder-service.ts`.
- **Ampliación local de B:** A06.05 · AP138/AP1119/AP1193–AP1195. En reminder-service.ts clasificar avisos ficticios de citas canceladas, vencidas o con revisión obsoleta. Pruebas unitarias del corte en apps/backend/tests/reminder-classification.test.ts. Sin despacho ni persistencia.
- **Integración por B:** A06.05 · AP1119/1120/1193–1196. En reminder-http.ts y reminder-worker.ts revalidar vencimiento, estado de la cola y destinatarios. Verificar ambos listados con PostgreSQL temporal en apps/backend/tests/reminder-pending.integration.test.ts. Sin despacho ni cambios de esquema. Escritor único B.
- **Transacciones por B:** A06.01/02/04/05/06 · AP1089/1092/1094/1101/1104/1105/1119/1120/1191/1194–1196. En apps/backend/src/ integrar appointment-assignments.ts, appointment-assignment-removal.ts, appointment-change-requests.ts, appointment-comments.ts, appointment-completion.ts, delegated-appointment-create.ts, delegated-civil-create.ts, reminder-service.ts, push-devices.ts y reminder-worker.ts con la admisión de agenda existente. Ruta adicional del módulo collaboration-mutation.ts para revertir la actividad provisional de sesión en los rechazos de A06. Pruebas en apps/backend/tests/collaboration-rpo.integration.test.ts. Sin cambios del contrato RPO, OTP, autenticación, esquema ni transporte.
- **Aceptación local:** Un aviso vencido o con destinatario retirado no resulta enviable, duplicados colapsan.
- **Integración y validación:** H1/H2/H5. Verificar integración de revisiones A05 y A05-T, RPO y contrato de aprobación para outbox y mutaciones. Probar OP06.
- **Subtareas de la ficha**
  - A06.01. Delegar y acuses
  - A06.02. solicitudes y expiración 7 días
  - A06.03. aprobación OTP transaccional
  - A06.04. finalización y comentarios
  - A06.05. outbox/avisos/consentimiento
  - A06.06. revocación/privatización
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- **Validación IA en Máquina A, código `8644e79` · AP1170–1172/AP1193–1196.** PostgreSQL 18.7 sintético, Prisma validate, generate y migrate deploy desde cero (78 migraciones). Siete suites de integración, 67/67 PASS. En reminder-civil, reminder-delivery y reminder-worker, V8: 305/323 líneas, 50/50 funciones, 356/407 ramas y 335/378 sentencias. Se conserva el ticket en la aceptación, la reconsulta usa el mismo identificador sin retransmitir, y la revocación durante la consulta impide guardar o devolver el recibo.
- **PITR local separado.** Exportación y restauración de una copia sintética en Máquina A con PostgreSQL 18.7, 78 migraciones, mismo sistema de archivos. El ensayo verificó SHA-256 de la copia y el punto `0/4010328`, rechazó WAL ausente, rotó credenciales antes del acceso, recuperó la instantánea y rechazó la escritura sin custodia. Reconciliación: un vencido, un cancelado, un incierto y un pendiente. Custodia externa, G11 operativo y entrega real quedan como deuda I02/I03. No se hizo envío externo.
- **Ampliación de A06.05 · AP1170–1172/AP1193–1196:** persistir el identificador devuelto por el proveedor, con ámbito e intento original, y reconsultar sin enviar ni conceder acceso obsoleto. Rutas de código: `apps/backend/src/reminder-delivery.ts`, `apps/backend/src/reminder-worker.ts` y `apps/backend/tests/reminder-delivery.integration.test.ts`. Persistencia aditiva bajo T-011a. Solo laboratorio sintético.

### T-011a — A06.05 — Persistencia de avisos de citas sin hora

- **ID:** T-011a
- **Padre:** T-011
- **Assignee/Machine:** A
- **Reclamo:** 2026-12-17T19:52:58+00:00 sobre `2cb8e10`. Reservas `T-011a`, `contract-migrations` y `contract-schema-prisma` verificadas en origin.
- **Dependencias:** T-010 y T-032.
- **Objetivo:** Ampliación aditiva autorizada por el propietario para la fecha inicial, hora y zona individual elegidas, revisión, cancelación y vencimiento de avisos civiles. Conservar la clave original de un intento incierto por destino para OP06.
- **No objetivos:** Producción, envío, credenciales, datos reales o cambio de las tablas históricas de citas.
- **Archivos permitidos:** `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/migrations/20261217000100_civil_reminders/migration.sql` y `apps/backend/tests/reminder-storage.integration.test.ts`. La integración de servicio y rutas se realiza en el padre.
- **Criterios de aceptación:** AP172/175/218, AP1193–1196. Validar propiedad, unicidad y vencimiento en PostgreSQL temporal. Conservar los avisos con hora y denegar intentos duplicados. G01–G07 y revisión G4 del PR de T-011.
- **Comando de verificación:** Prisma validate y generate, migrate deploy en agenda_test temporal, Vitest dirigido y `pnpm verify`.
- **Evidencia local B en 5d82377**. Windows y PostgreSQL temporal en localhost. Prisma validate, generate y migrate deploy PASS desde cero y desde la migración anterior con un recordatorio de prueba con hora. Se conservaron los datos del aviso y su salida pendiente. Segunda ejecución sin migraciones pendientes, sin diferencias nuevas en migrate diff. Vitest reminder-storage.integration PASS 3/3, TypeScript y ESLint dirigidos y `pnpm verify` PASS. Sin ejecución en producción.
- **Estado:** DONE · Persistencia civil y recibos integrados con T-011 por [PR #94](https://github.com/osbaldoXxC/angendaVirtual/pull/94), squash `b72892e`. Prisma validate/generate, migración desde cero y pruebas de unicidad y reconsulta en PostgreSQL sintético PASS.
- **Contrato adicional de laboratorio · AP1193–1196:** `apps/backend/prisma/schema.prisma` y nueva migración aditiva `apps/backend/prisma/migrations/20261218000100_reminder_provider_receipts/migration.sql`. Sin editar migraciones anteriores ni datos existentes. Escritor único de los contratos y del módulo: Máquina A bajo los dos leases de T-011a. Verificar Prisma y pruebas de recibo con PostgreSQL ficticio.

### T-013 — W01 — Web base

- **ID:** T-013
- **Assignee/Machine:** A
- **Ficha de origen:** [W01](docs/gobierno/tareas/W01.md) · F04 · P1
- **Objetivo:** Completar la base web con sesión segura, calendario, editor, internacionalización y diseño adaptable.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/web/src/main.tsx`, `apps/web/src/AgendaApp.tsx`, `apps/web/src/agenda.css`, `apps/web/src/CalendarViews.tsx`, `apps/web/src/AppointmentEditor.tsx`, `apps/web/src/editor-messages.ts`, `apps/web/src/SessionManager.tsx`, `apps/web/src/session-messages.ts` (derivado de ficha W01).
- **Dependencias:** T-008 (A04), T-009 (A05)
- **Condiciones de la ficha:** Auditoría de librerías, prototipos y validación de Microsoft Edge como único navegador de W01.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) React/Vite, es-MX/en-US, navegación accesible, RAM sin localStorage, formularios validados. **Validación en I02 (firmado 2026-12-17):** G08 manual pendiente en Microsoft Edge (lector de pantalla y zoom) y recuperación externa G11. La agregación global de G05 sigue en I02. W02/T-014 puede usar la evidencia local de W01 por excepción firmada, conservando T-011 y T-012.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Corte B de verificación W01 en 7e12f4f · G02/G05/G06**. En `apps/web/tests/calendar-navigation.test.cjs` y `apps/web/tests/w01-coverage.cjs`, probar en Edge el editor y los estados de navegación y sesión con respuestas ficticias (AP310/331/670/749/1113/1191, solo cliente). Medir V8 con mapas de fuentes de los cuatro archivos TS/TSX modificados, sin sumar E2E a la cobertura global (AP756/758–763). En esta ficha completar el inventario y los controles de manifiestos públicos de web (AP753–755/1060/1062). Sin instalaciones, cambios de configuración, contratos ni operaciones sobre datos reales. I02 conserva la agregación y G08 la revisión manual.
- **W01.01 · B, 17/12/2026, AP753–755/1060/1062**. Base `7e12f4f`, blob de `pnpm-lock.yaml` `d741c9ef`. En Windows, Node 24.24.0 y pnpm 11.25.0, repetir `pnpm.cmd --filter @agenda-virtual/web list --depth Infinity --json` recorriendo dependencies, devDependencies y optionalDependencies por par nombre/versión. Esta medición sustituye el recuento anterior de 98. Se obtuvieron 99 pares únicos públicos (39 locales y 60 solo en metadatos). En `registry.npmjs.org` cotejar nombre, versión e integridad publicada con el lock y verificar con `node:crypto` las firmas SHA-256 sobre nombre@versión:integridad y claves de `/-/npm/v1/keys`. PASS 99/99. `/-/npm/v1/security/advisories/bulk` HTTP 200, sin avisos. Sin deprecaciones declaradas. 81 MIT, 12 MPL-2.0, 2 Apache-2.0, 2 BSD-3-Clause, 1 BSD-2-Clause y 1 ISC. Revisar antes de instalar los scripts declarados por esbuild 0.28.2 (postinstall) y fsevents 2.3.3 (install, opcional para macOS). Sin ejecución de esos scripts ni descarga de binarios. No equivale a verificar el contenido instalado o una licencia de activos.
- **W01.01 · transitivas de candidatos sin adoptar**. Para las cuatro versiones de candidatos ya identificadas, ensayo en memoria con metadatos públicos npm y `semver.maxSatisfying` 7.8.6 sobre dependencies y optionalDependencies recursivas, sin resolver peers implícitos. 267 pares, sin rangos pendientes, SHA-256 de los nombres@versiones ordenados y unidos con LF sin salto final `dcee6cc50307f8940390c859a0ea73a7fe5cfd4abb1d29be2a6e39be8cc952cf`. Firmas 267/267 PASS, npm bulk HTTP 200 sin avisos. Ningún preinstall/install/postinstall, deprecación o engine Node incompatible declarado. 217 MIT, 14 ISC, 12 MPL-2.0, 7 Apache-2.0, 6 BSD-3-Clause, 4 BSD-2-Clause, 4 BlueOak-1.0.0, 1 0BSD, 1 CC-BY-4.0, 1 MIT o CC0-1.0. 23 paquetes restringen SO o CPU, incluidos Oxide win32-x64-msvc y win32-arm64-msvc 4.3.5. Esta estimación depende de la fecha y no sustituye la resolución congelada de pnpm, la revisión de código nativo, componentes, licencias y accesibilidad de activos ni la decisión de rutas. Revalidar antes de adoptar, ante avisos críticos y cada 15 días. Sin modificación de dependencias.
- **W01.02–05 · B, 17/12/2026, `f62b431` sobre `7e12f4f`**. Windows, Edge 159.0.4402.55 vía playwright-core 1.66.0, Node 24.24.0. `$env:W01_COVERAGE='1'; node --test apps/web/tests/calendar-navigation.test.cjs` PASS 11/11, respuestas ficticias. AP310/331/670/749/1113/1191 parciales. Comprueba límites de fechas civiles y horarios, salto y repetición de hora, consentimiento de solapamiento, edición y conflicto, eliminación simulada con previsualización y restauración, cancelación y fin con reintento idéntico, selección de sesión, cierre no confirmado y rechazo de 304 incoherente. Solo conducta del cliente. No acredita autorización, idempotencia o recuperación del servidor. Prettier dirigido PASS para los dos archivos de prueba. `pnpm.cmd verify` PASS, typecheck, lint, Vitest 235 aprobadas y 32 omitidas, Node 16/16.
- **Cobertura local del cambio · AP756/758–763, G05 PARTIAL**. V8 de Edge sobre el mismo bundle de esbuild 0.28.2 en cada página. Unir rangos antes de convertir con ast-v8-to-istanbul 1.0.8 del proveedor Vitest 5.1.1. Se exige un mapa único y contenido idéntico para cada una de las cuatro fuentes completas TS/TSX cambiadas desde `2cb8e10`. Las cuatro pruebas iniciales cubrían 353/596 líneas, 66/132 funciones, 528/906 ramas y 370/644 sentencias. Con las siete nuevas, **524/596 líneas (87,91 %), 107/132 funciones (81,06 %), 762/906 ramas (84,10 %) y 545/644 sentencias (84,62 %)**. El conjunto supera el 80 % en cada indicador. En AgendaApp por separado quedan 48/71 funciones y 320/404 ramas. CSS no es JS/TS. Estas cifras diagnósticas de navegador no se suman a Vitest ni acreditan todos los críticos, el módulo completo o la agregación de I02.
- **W01.03/04 · AP670, AP749, AP1113, AP1191**. En `apps/web/src/AppointmentEditor.tsx` validar la versión devuelta al editar, cancelar o completar antes de anunciar éxito. En `apps/web/tests/appointment-editor.test.mjs` comprobar reintento con la misma clave y edición positiva opcional con PostgreSQL, usando el ayudante sintético de A06 solo en la prueba conjunta. Sin cambios de API o autenticación.
- **Evidencia local B en 895e113**. Windows, Edge, `pnpm verify` y Prettier PASS. Vitest sobre `apps/web/tests/appointment-editor.test.mjs` PASS 3/3 en PostgreSQL temporal con `AGENDA_ALLOW_SYNTHETIC_DB=1`, `AGENDA_TEST_PREPARED=1` y el ayudante `apps/backend/tests/collaboration-custody-fixture.ts` de A06 (a5bad83) cargado en memoria por Vite. Confirmó edición real, recarga, un solo recibo y evento de auditoría, conservación de instantes DST y revocación. Comprobó por separado con respuestas simuladas el reintento idéntico al recibir una versión errónea. Para repetir el caso positivo se requiere el ayudante A06 en el árbol conjunto. Las firmas locales no acreditan recuperación externa.
- **W01.03 y W01.04 · AP457, AP684–686**. En `apps/web/src/AgendaApp.tsx` aislar las respuestas y avisos de expiración por sesión, y rechazar listados superados por otra lectura. Reproducir en Edge una edición cuya respuesta llega tras revalidar otra sesión en `apps/web/tests/calendar-navigation.test.cjs`. Sin modificar el transporte A07 ni los módulos de A.
- **Evidencia local B en cd36cdc**. Windows y Edge. `node --test apps/web/tests/calendar-navigation.test.cjs` PASS 3/3 tras reproducir la expulsión por un 401 de la sesión anterior. Ni el 401 ni el 200 tardíos desplazan la sesión nueva o recargan su lista. En `apps/web/tests/appointment-editor.test.mjs` esperar las rutas de Edge antes de detener el servidor eliminó un error de socket. Vitest PASS 3/3 con PostgreSQL temporal, `AGENDA_TEST_PREPARED=1` y fixture sintética de A06 (a5bad83) cargada en memoria. Prettier dirigido y `pnpm verify` PASS.
- **W01 · AP767–769, AP783, AP817 y AP1079 · decisión del propietario**. Para T-013 la matriz de navegadores queda limitada a Microsoft Edge. Este alcance sustituye el requisito anterior de validar cuatro navegadores en W01. No se presume compatibilidad con otras plataformas. B registra la versión real y amplía `apps/web/tests/calendar-navigation.test.cjs` para probar teclado y foco en un área reducida, ambos idiomas y contraste forzado. Se conserva la revisión manual de accesibilidad.
- **Evidencia local B en c39c9ea**. Windows, Microsoft Edge 159.0.4402.55. `node --test apps/web/tests/calendar-navigation.test.cjs` PASS 3/3 y `pnpm verify` PASS. Se recorrieron los seis controles del calendario en ambos sentidos con Tab y Mayús+Tab, español e inglés, colores forzados y ventana de 320 × 256 píxeles CSS. Se comprobó el foco visible, sin superposición en el centro del control ni desplazamiento horizontal. La prueba automática no acredita lector de pantalla ni revisión manual WCAG.
- **W01.03 · AP783/817/1079**. En `apps/web/src/AgendaApp.tsx` devolver el foco al título de acceso al caducar la sesión y al cambiar de paso del formulario. En `apps/web/tests/calendar-navigation.test.cjs` comprobar en Edge que Tab llegue al control del paso actual. Sin modificar autenticación ni transporte.
- **Evidencia local B en 0ee2a79**. Microsoft Edge 159.0.4402.55 en Windows. Se reprodujo que el foco no llegaba al título al caducar la sesión. `node --test apps/web/tests/calendar-navigation.test.cjs` PASS 4/4 tras corregirlo. Tab alcanza correo, código y selector de sesiones en el paso correspondiente y vuelve al correo sin conservar contraseña. `pnpm verify` PASS. La revisión manual con lector de pantalla sigue pendiente.
- **W01 · AP670, AP783, AP817 y AP1079.** Revisión visual en Edge con datos ficticios. El título conservaba el foco pero quedaba fuera de pantalla al cambiar de 320 a 1280 y 768 px. En `apps/web/src/AppointmentEditor.tsx`, `apps/web/src/agenda.css` y `apps/web/tests/calendar-navigation.test.cjs`, mantener visible el control activo tras el reflujo, reforzar el contraste de bordes y comprobar el anillo del foco sin perder el borrador. La inspección de capturas no cubre el lector de pantalla.
- **Reflujo en `34c4d06`**. Edge 159 Windows con datos ficticios. La regresión falló antes del ajuste y pasó después. Revisión visual de capturas de calendario claro y oscuro, controles con colores forzados es-MX y en-US, detalle y retorno al editor. Anillo y borrador visibles en 1280, 768 y 320 px. `W01_COVERAGE=1 node --test apps/web/tests/calendar-navigation.test.cjs` PASS 11/11. Cuatro archivos modificados, líneas 530/602, funciones 109/134, ramas 765/910 y sentencias 552/651. `pnpm verify` PASS, 16 Node, Prettier dirigido PASS. Sigue pendiente la revisión manual interactiva con lector y la agregación de I02.
- **W01 · AP670, AP783 y AP817**. En `apps/web/src/AgendaApp.tsx` y `apps/web/tests/calendar-navigation.test.cjs`, comprobar paneles de detalle con teclado y revocación durante la edición. Retirar el detalle, las acciones afectadas y el borrador de una cita revocada al recibir 403/404, sin guardar ni conservar información en caché.
- **Revocación en `ee95520`**. En Edge 159 Windows, la prueba de acceso perdido durante edición falló antes de corregir el borrador residual. Tras el ajuste, 403 y 404 cierran las acciones de la cita afectada, vacían identificador y caché, renuevan las listas y devuelven el foco sin guardar. `W01_COVERAGE=1 pnpm verify` PASS, 235 Vitest, 32 omitidas y 17/17 Node (12 de calendario). Prettier dirigido PASS. Cobertura V8 en Edge de cuatro fuentes TS/TSX modificadas, líneas 554/613 (90,37 %), funciones 120/136 (88,23 %), ramas 781/912 (85,63 %) y sentencias 577/663 (87,02 %). Sin sumarla a la global. `node -` con axe-core 4.14.1 firmado y comprobado en memoria, 32/32 análisis regionales sin infracciones ni inconclusas, acceso, cabecera de agenda, calendario y detalle con editor, ambos idiomas y temas, anchos 320/1600. G08 pendiente de lector, zoom y revisión manual completa. G4 pendiente.
- **W01.03 · AP457/AP756–763/AP783/AP817/AP1079**. En `apps/web/src/SessionManager.tsx` y `apps/web/src/session-messages.ts` completar el nombre accesible y foco del editor de etiqueta. En `apps/web/tests/calendar-navigation.test.cjs` probar la etiqueta y el estado de cierres con el punto de entrada web real y respuestas ficticias. En `apps/web/tests/w01-coverage.cjs` medir las siete fuentes TS/TSX de W01 sin sumar estas pruebas a I02. No cambia el contrato de sesiones.
- **Evidencia de B en `8e6b47f` · W01.03 y G05**. Microsoft Edge 159 en Windows con el punto de entrada real, casos bilingües de edición por teclado, confirmación de cierre más consulta, cancelación del cierre masivo y purga al recibir 401. Ocho análisis de axe-core 4.14.1 del panel sin infracciones ni resultados inconclusos, en dos idiomas, dos temas y anchos 320/1600 px. `W01_COVERAGE=1 pnpm verify` PASS con 235 Vitest, 32 omitidas y 19 Node. V8 de las siete fuentes TS/TSX de W01, líneas 683/776 (88,01 %), funciones 146/162 (90,12 %), ramas 886/1050 (84,38 %) y sentencias 709/838 (84,60 %). En `SessionManager.tsx` individual quedan por debajo del 80 % líneas, ramas y sentencias. La cobertura global corresponde a I02. TypeScript dirigido, Prettier y compilación web PASS. Vite avisó del tamaño del JS.
- **Estado:** DONE en alcance local W01. PR #96 integrado en `839766b` y reparación de foco del PR #104 integrada en `ecb69d8`. En `73f24f6`, pnpm verify con Edge y CI aprobados; los cuatro indicadores locales de SessionManager superaron el 80 %. Validación en I02 (firmado 2026-12-17): accesibilidad manual en Edge y recuperación externa. G05 agregado sigue pendiente en I02.
- **Reparación de Máquina A · AP457, AP783, AP817 y AP1079.** En `apps/web/src/SessionManager.tsx` y `apps/web/tests/calendar-navigation.test.cjs`, el foco llega a Actualizar lista cuando el guardado o la revalidación fallan, al control de edición tras una consulta exitosa y al acceso tras un 401. En Windows con Edge 158.0.4370.45, `W01_COVERAGE=1 pnpm verify` PASS (235 Vitest aprobadas, 32 omitidas y 20 Node aprobadas). V8 de Edge para SessionManager: 149/167 líneas, 26/26 funciones, 118/147 ramas y 153/179 sentencias. Los casos usan datos ficticios. La revisión manual con lector de pantalla y zoom queda NO EJECUTADA en esta reparación.
- **Programación independiente:** 02/05 · Tokens, i18n y navegación adaptable con estado en memoria.
- **Rutas del corte:** `apps/web/src/agenda.css`, `apps/web/src/CalendarViews.tsx`.
- **Ampliación local de B:** W01.02/05 · AP310/AP331/AP749. Prueba en apps/web/tests/calendar-navigation.test.cjs. En CalendarViews.tsx y agenda.css permitir abrir un día desde mes o semana y mantener el foco en la navegación. Probar con teclado y fechas ficticias en Edge en ambos idiomas, sin conectar datos reales.
- **Integración de B:** W01.03/04 · AP175/AP670/AP749/AP1113. En apps/web/src/AppointmentEditor.tsx y apps/web/src/editor-messages.ts verificar instantes, zona y duración. En apps/web/tests/appointment-editor.test.mjs comprobar altas y ediciones con datos ficticios e importar con Vitest el contrato de A05. Probar también sesión, rechazo protegido y revocación contra A04/A05 en PostgreSQL local aislado. Escritor único B.
- **Pruebas de integración:** 10ad3dc · Windows, Edge, PostgreSQL 18.7 temporal. pnpm exec vitest run apps/web/tests/appointment-editor.test.mjs con AGENDA_ALLOW_SYNTHETIC_DB=1 y agenda_test aislada, 2/2 PASS. Horas repetidas, rango inválido, edición y reintento con 503 sin cambiar la cita, revocación con 401 y limpieza del editor. Ensayo local adicional de alta y reintento con 503 sin duplicación. pnpm --filter @agenda-virtual/web run build y pnpm format:check PASS. G05 y G08 pendientes de certificación.
- **Ampliación W01.01–05 · B, único escritor, base 96affd4 (A04/A05 integrados):** AP180/181/310/331/749/1064/1066–1068/1072–1074/1077/1079. En `apps/web/src/AgendaApp.tsx`, `apps/web/src/CalendarViews.tsx`, `apps/web/src/AppointmentEditor.tsx` y `apps/web/src/agenda.css` facilitar acceso por teclado al calendario, lista, detalle y editor, foco y reflujo con borrador, zona y estados de carga/vacío/paginación. Extender `apps/web/tests/calendar-navigation.test.cjs` con Edge, ambos idiomas, anchos y temas, datos ficticios, errores y reintento. G01–08 del alcance web. Auditar en TASKS versiones, dependencias y navegadores disponibles (AP753–755/767–769/1060/1062/1082). Sin instalar, sin rutas nuevas, cambios de seguridad, API o módulos compartidos. Excluir móvil, colaboración y despliegue por pertenecer a otras fichas. Mantener pendientes RPO positivo y validación manual si faltan sus entradas.
- **W01.01 · auditoría diferencial de B (17/12/2026, AP753–755/1060/1062, G02/G06 parciales).** `pnpm.cmd --filter @agenda-virtual/web list --depth Infinity --json` y npm Registry `/-/npm/v1/security/advisories/bulk` para los 98 pares públicos nombre/versión de web, incluidos opcionales, HTTP 200 sin avisos. De 38 manifiestos presentes, 30 MIT, 2 Apache-2.0, 2 MPL-2.0, 1 ISC, 2 BSD-3-Clause, 1 BSD-2-Clause. Solo esbuild 0.28.2 declara script de instalación. Otros 60 manifiestos ausentes localmente. `pnpm.cmd --filter @agenda-virtual/web audit --json` incluyó el workspace y reportó minimatch con 2 moderadas y 1 baja (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4, GHSA-3924-r96c-gp9w), sin altas/críticas. `pnpm.cmd --filter @agenda-virtual/web why minimatch` sin ruta, `pnpm.cmd why minimatch` muestra Expo. Seguimiento fuera de W01, sin actualizar ni modificar lock.
- **Candidatos sin instalación.** Metadatos, firma de registro y SHA-512 de tarballs de registry.npmjs.org verificados en memoria. Sin preinstall/install/postinstall ni avisos directos en npm bulk. Tailwind CSS 4.3.5 y @tailwindcss/vite 4.3.5 (MIT), plugin compatible con Vite 7.3.8, pendientes revisión de Oxide nativo, estilos generados y contraste. CLI shadcn 4.24.1 (MIT, Node ≥20.18.1, 32 dependencias), pendiente auditoría del código y activos de cada componente, foco y semántica. React Router 8.5.5 (MIT, Node ≥22.22.0, React/DOM ≥19.2.7), compatible por rangos con Node 24.24.0 y React/DOM 19.3.1. Pendientes transitivas, peso integrado y ADR de rutas, recarga, errores, Query y autorización servidor. Sin adopción ni sustitución de stack. Revalidar cada 15 días, ante críticas o cambios.
- **W01.02–05 · 0d214a4 · Windows 10.0.19044, pnpm 11.25.0, Edge 159.0.4402.55, playwright-core 1.66.0.** Prototipo ejecutable en AgendaApp. `apps/web/tests/calendar-navigation.test.cjs` en `pnpm.cmd verify`, PASS 2/2 con fixtures para los AP del corte. Mes y semana desde lunes, cambio de idioma y temas automático/manual, día de 23 horas en America/New_York, paginación y reintento tras 503, 403/404 indistinguibles y salida con 401, foco en detalle y retorno del editor. Sin desbordamiento horizontal ni pérdida del borrador al cambiar entre 1280, 768 y 320 px. `pnpm.cmd --filter @agenda-virtual/web run build` PASS (aviso de JS >500 kB), `pnpm.cmd format:check` y `pnpm.cmd verify` PASS (typecheck, lint, Vitest 235 aprobadas y 31 omitidas, Node 7 aprobadas).
- **AP767–769/1079/1082 · 0d214a4.** Ensayo puntual con `node -`, Playwright msedge y axe-core 4.14.1 (MPL-2.0, sin dependencias, mismo control de firma, integridad y avisos) en memoria, sin instalación. `axe.run` por región con etiquetas wcag2a, wcag2aa, wcag21a, wcag21aa y wcag22aa. En la primera pasada las flechas dejaron inconclusa label-content-name-mismatch. Tras mostrar el texto localizado, 32/32 análisis sin infracciones ni inconclusas en .auth-panel, .workspace-heading, .calendar-views y .detail con editor abierto, es-MX/en-US × claro/oscuro × 320/1600 px en Edge. No certifica WCAG. Chrome, Firefox y Safari reales, revisión manual con lector, zoom y escritura positiva protegida por RPO NO EJECUTADOS en este corte. G05 parcial, E2E separado de la medición V8/Istanbul. Para W01 se revalidará Edge estable en la entrega según la decisión posterior del propietario.
- **A04/A05 · repetición del orquestador B durante esta iteración.** `pnpm.cmd exec vitest run apps/web/tests/appointment-editor.test.mjs` con `AGENDA_ALLOW_SYNTHETIC_DB=1` y PostgreSQL temporal, PASS 2/2 en 76.61 s. Evidencia suplementaria del editor, sin atribuirle validación RPO positiva ni certificación del SHA de integración.
- **Aceptación local:** Vista mensual desde lunes, ambos idiomas, foco visible y cambio de tema sin almacenamiento web.
- **Integración y validación:** H3 y auditoría de dependencias antes de instalar. Verificar contratos de agenda y editor contra A05.
- **Subtareas de la ficha**
  - W01.01. Auditar Tailwind/shadcn/router
  - W01.02. tokens índigo e i18n
  - W01.03. sesión segura
  - W01.04. calendario y editor
  - W01.05. layout adaptativo
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.

### T-015 — M01 — Móvil base seguro

- **ID:** T-015
- **Assignee/Machine:** A
- **Ficha de origen:** [M01](docs/gobierno/tareas/M01.md) · F04 · P1
- **Objetivo:** Completar la base móvil con navegación, sesión segura, bloqueo en segundo plano y biometría.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/mobile/App.tsx`, `apps/mobile/src/MobileApp.tsx`, `apps/mobile/src/SessionManager.tsx`, `apps/mobile/src/session/**`, `apps/mobile/src/session-messages.ts`, `apps/mobile/src/strings.ts` (derivado de ficha M01).
- **Rutas ratificadas del módulo:** `apps/mobile/src/navigation/**` y `apps/mobile/src/session/biometrics.ts`. Navegación y bloqueo Android. iOS tras auditoría.
- **Dependencias:** T-008 (A04)
- **Condiciones de la ficha:** Android 14/API 34 aprobado por el usuario el 2026-12-15 como mínimo de producto a validar. iOS, equipos físicos y revisión de parches siguen sujetos a su propia evidencia.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G08) Sesiones y cambios de estado seguros, sin credenciales inseguras. El ensayo en emulador Android 14/API 34 es suficiente para el cierre de T-015 en ese alcance local. **Validación en I02 (firmado 2026-12-17):** Android físico, iOS nativo y decisión/verificación del mínimo de iOS.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high) · Máquina A.
- **Ampliación L de M01.01, M01.03 y M01.04.** Máquina A, único escritor. Registrar en `apps/mobile/tests/t015/physical-check.mjs` la comprobación local de dispositivo sin identificadores, en `apps/mobile/tests/t015/fixture.tsx` la entrada independiente para probar la app real con respuestas sintéticas y sin red y en `apps/mobile/tests/t015/physical-check.test.ts` sus casos de regresión. Registrar la prueba y auditoría en `docs/operacion/t015-dispositivos.md`. Ampliar `apps/mobile/src/session/mobile-session.test.ts` para AP1163–1165, rechazo de almacenamiento, rotación y bloqueo de respuestas. AP696, AP765 y AP1164 con laboratorio propio, sin datos reales ni cambios de permisos o dependencias del producto. El usuario acepta el emulador Android 14 para habilitar T-027 solo en Android local con datos ficticios. G08 y T-015 continúan abiertos hasta validar los demás requisitos.
- **Estado:** DONE en el alcance local firmado. PR #83 integrado en `2cb8e10`, con CI de `cfdf3ed` y evidencia en [ensayo del 2026-12-17](docs/operacion/t015-dispositivos.md). Emulador Android 14/API 34 con autenticación de laboratorio, bloqueo, rotación, reinicio y cierre. AP1163 unitario PASS y AP1164/AP1165 mantienen su evidencia parcial de emulador. Validación en I02 (firmado 2026-12-17): Android físico, iOS nativo y mínimo iOS. AP696/AP765/AP1166 físicos NO EJECUTADOS.
- **Reserva propia revalidada:** A conservó el lease durante el cierre local. El [PR #83](https://github.com/osbaldoXxC/angendaVirtual/pull/83) quedó integrado en `2cb8e10`. Las validaciones transferidas permanecen abiertas en I02.
- **Subtareas de la ficha**
  - M01.01. Auditar Expo y NativeWind
  - M01.02. React Navigation
  - M01.03. login y SecureStore
  - M01.04. bloqueo segundo plano
  - M01.05. biometría y preferencias
- Autorizado: trabajo de biometría en Android mínimo. iOS y dispositivos físicos quedan pendientes de auditoría.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- Lease confirmado por A en `origin` el 2026-12-16T01:39:42Z sobre `c6dc180`.
- Evidencia sobre `3130f1e`, base `c6dc180`. Reproducción inicial con dos pruebas rojas de lectura privada estando bloqueada. Tras corregir el transporte, seis pruebas con `pnpm exec vitest run apps/mobile/src/session/mobile-session.test.ts` pasan, incluidas respuesta tardía, bloqueo de arranque y reanudación explícita. AP1164 en capa JS. Access permanece en RAM y refresh en SecureStore.
- `pnpm --filter @agenda-virtual/mobile exec expo export --platform android` generó el bundle Hermes con Expo 58.1.2/RN 0.88.2. El manifiesto de RN exige `compileSdk=37` y `targetSdk=36`, con mínimo técnico 24. Se instalaron la plataforma oficial API 37 y la imagen Google ATD API 34 x86_64 en un SDK aislado. La prueba compiló un APK de laboratorio con `minSdk=34`, `targetSdk=36` y `compileSdk=37` mediante `gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64 -Pandroid.minSdkVersion=34` y bundle incluido. La preparación local acortó rutas CMake/Ninja sin cambiar código de la app ni configuración global de Windows.
- Ensayo del 2026-12-16 UTC en emulador `AgendaT015Api34`, sobre los archivos de la app de `6da7188` y alteraciones de compilación del laboratorio. APK SHA-256 `2e6e5734d8e30f9963943934ac209a28817d3d1efa7fce1d2081319c57f9795c`. La instalación y arranque bloqueado pasaron. La UI denegó desbloquear sin autenticación y permaneció bloqueada al volver después de Home. AP1164 conserva evidencia parcial. La imagen ATD rechazó un PIN efímero con `The device does not support lock screen`.
- Segundo ensayo del 2026-12-16 UTC con el mismo APK en el emulador `AgendaT015Aosp34`, imagen oficial AOSP Android 14/API 34 x86_64 rev. 4, parche 2023-09-05. PASS local de instalación, arranque bloqueado, denegación sin credencial y retorno bloqueado. El PIN temporal y la huella virtual inscrita abrieron la pantalla de LOGIN sin sesión previa. Android rechazó una huella virtual no inscrita. Al regresar de segundo plano la pantalla de LOGIN quedó bloqueada.
- Ensayo adicional de AP1164 con APK de laboratorio independiente SHA-256 `03c2cb92fcf7906bb027f5df448f90c3eb0584ed6202d444c896d37108e43d9b`. El bundle sustituyó las respuestas HTTP por datos ficticios en memoria y ejecutó el código móvil del módulo con LocalAuthentication y SecureStore nativos. PASS de LOGIN, escritura de refresh protegida, visualización de cita ficticia, ocultamiento al volver del segundo plano, lectura y rotación de refresh tras autenticación, y uso de la credencial rotada después de reiniciar el proceso. El APK del ensayo se usó únicamente en el emulador y los datos ficticios se retiraron al terminar. AP696/AP765 físicos quedan NO EJECUTADOS.

### T-029 — I01 — Infraestructura local y diseño AWS

- **ID:** T-029
- **Assignee/Machine:** A
- **Ficha de origen:** [I01](docs/gobierno/tareas/I01.md) · F06 · P0
- **Objetivo:** Verificar la infraestructura local y diseñar red, estado Terraform, respaldos, capacidad y operación para AWS.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `docs/operacion/TERRAFORM-Y-RESPALDOS.md`, `docs/operacion/PRESUPUESTO-Y-GATES.md` (derivado de ficha I01).
- **Rutas ratificadas del módulo:** `infra/terraform/agenda/**`, `docs/operacion/runbooks/recuperacion-local.md` y `docs/operacion/runbooks/contencion.md`. Sin estado, claves, ejecución remota ni guard del backend.
- **Dependencias:** T-006 (A02), T-008 (A04)
- **Condiciones de la ficha:** Dominios, SKU, precios, DNS, backup/lock/secretos y autorizaciones facturables.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G10, G11, G12) Diseño reproducible con Terraform, staging aislado y evidencia local, incluido el contrato local de recuperación. **Validación en I02 (firmado 2026-12-17):** ingreso TLS y entrega privada, carga ARM64 (G10), recuperación operativa y reconciliación con RPO ≤ 1 h y RTO ≤ 8 h (G11), y costo total ≤ 18 USD/mes, incluidos impuestos y pruebas (G12). Cualquier apply requiere autorización.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol (high) · Máquina A.
- **Estado:** DONE en alcance local I01. Contrato I01.04 integrado en `296c621`. Terraform reproducible, staging aislado y evidencia local del PR #101 integrados en `1e41599`. CI incluye Terraform offline y staging sin AWS. Validación en I02 (firmado 2026-12-17): ingreso TLS/entrega privada, carga ARM64, recuperación operativa y costo mensual total. Cualquier apply requiere autorización específica.
- **Reserva propia revalidada:** A creó el lease sobre `c6dc180`. El PR #81 entregó I01.04 y el PR #101 integró el alcance local firmado. G10–G12 operativos quedan pendientes en I02.
- **Subtareas de la ficha**
  - I01.01. Auditar Docker/ARM
  - I01.02. Terraform plan y estado
  - I01.03. red y TLS
  - I01.04. backup WAL/PITR
  - I01.05. costos y capacidad
  - I01.06. runbooks de operación
- Autorizado: escribir código Terraform y runbooks. No autorizado: ejecutar apply, crear recursos facturables ni consumir AWS real. Cualquier apply requiere autorización humana específica.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- **Evaluación I01.03/I01.05:** se verificaron precios públicos de Virginia y salida DNS desde el laboratorio. NAT zonal permanente, un endpoint de interfaz permanente y el plan fijo CloudFront con origen privado superan el tope en los escenarios documentados. El ingreso privado con cobro por uso sigue condicionado a validar la salida a GHCR, recuperación, cargos e impuestos. AP1173/AP1175 conservan evidencia parcial.
- **Huella de WAL y respaldos:** `5f1e241` verificó PostgreSQL 18.7 Docker AMD64 y ARM64 emulado con una y mil transacciones ficticias, copia base y tamaños sin comprimir y con gzip. El costo de S3 se contrastó con su lista pública de Virginia. AP1173/AP1175 siguen parciales. G10–G12 conservan sus condiciones.
- **Pérdida del origen local:** `e7e69a0` interrumpió la instancia ficticia y restauró dos de tres filas confirmadas en Docker AMD64 y ARM64 emulado. Se registraron por separado la fila excluida, el intervalo entre commits y el tiempo hasta la lectura verificada. AP1178/AP1185/AP1188 quedan parciales. G11 operativo conserva sus condiciones.
- **Exclusión de estado:** `c7ad0cd` reprodujo en loopback dos planes con Terraform 1.17.3. El segundo rechazó la concurrencia, preservó el bloqueo ajeno y pasó al reintentar. Terraform 1.9.5 rechazó `use_lockfile`. AP568 conserva evidencia local parcial.
- **Recuperación de estado:** `27d49ae` verificó AP568 y AP569 en [loopback](docs/operacion/TERRAFORM-Y-RESPALDOS.md). PASS de restauración de la versión ficticia autorizada, conservación del historial y rechazo al cambiar la versión o el bloqueo durante la lectura. Sin estado real ni AWS. Validación operativa pendiente.
- **Entrega de imágenes:** paquete ARM64 con manifiesto, SHA-256 y verificación OCI antes de importar. Se probaron la importación de las tres imágenes, su reintento sin duplicación, el rechazo de archivos alterados y el proxy con el backend importado. [Entrega privada](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--paquete-de-imágenes-para-entrega-privada). El plan simulado restringe el endpoint y el perfil a cuatro versiones de S3. Faltan verificar el transporte y el arranque en EC2 real.
- **Proxy de staging:** `a08814f` conecta dos réplicas ARM64 emuladas del backend con Nginx autorizado. TLS verificado, aislamiento de dos sesiones, cierre sin reintento y lecturas por la réplica sana. [Ensayo local](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--tls-y-reparto-de-réplicas-con-nginx-en-laboratorio). Falta validar la topología en AWS.
- **Certificados e imagen ARM64 de staging:** ACM emitió ambos certificados y se verificaron sus nombres y cadenas. `406b2a3` construyó la imagen de backend. `5ca41eb` verificó revisión, 76 migraciones y HTTPS en ARM64 emulado. [Evidencia del runtime](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--certificados-emitidos-e-imagen-arm64-de-staging). Faltan balanceador real, despliegue privado y validación operacional.
- **Hostinger y TLS de staging:** El titular eligió `agenda-staging`, `api-agenda-staging` y `origen-agenda-staging` bajo su dominio. Tres CNAME de validación publicados y verificados. Los registros anteriores quedaron intactos. [Diseño DNS y certificados](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--nombres-de-staging-en-hostinger). El tráfico queda pendiente de la distribución y de la aplicación en AWS.
- **Prueba AWS autorizada:** Terraform creó y retiró 16 recursos temporales. AWS confirmó arranque ARM64 nativo, frontend privado en S3 y EBS Multi-AZ `in-sync`/`ready`. `2a887aa` validó web compilada y API HTTPS con las 76 migraciones en staging local y añadió el control a CI. Ver [evidencia](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--prueba-temporal-en-aws-y-arranque-de-la-aplicación-local). Faltan TLS de origen, ejecución de la aplicación en AWS, ejercicio de recuperación y medición de carga y costo completos.
- **Extensión autorizada para I01.02/03:** `.github/workflows/terraform-check.yml` para validación automática sin credenciales AWS ni despliegue. Proveedor oficial `hashicorp/aws` fijado y CLI temporal. `a7bd28d` añade tres planes simulados y `68c1484` comprueba los comandos de Multi-AZ. [Alcance y resultados](docs/operacion/TERRAFORM-Y-RESPALDOS.md#t-029--plan-privado-simulado-y-ci). Continúan pendientes red real, capacidad ARM, recuperación y costo completo.
- **Diseño elegido por el titular:** EC2 privada `t4g.small`, Docker Compose y balanceador local, gp3 de sistema y datos Multi-AZ, CloudFront con origen VPC, S3 web privado con OAC, Gateway Endpoint para S3, API sin caché y DNS de Hostinger pendiente de confirmar. `fdb897a` separa el [subtotal](docs/operacion/PRESUPUESTO-Y-GATES.md) de 14,8992 USD del total pendiente. `f8d8cdb` restaura copias y WAL comprimidos en [Docker aislado](docs/operacion/runbooks/recuperacion-local.md). La retención sigue en 30 días. Sin autorización de gasto ni cambios DNS.
- **Reparto y presupuesto de T-029:** `dadba14` verificó con Compose 80 solicitudes sintéticas, exclusión de réplicas y reinicio tras salida. `273c89d` ajustó el [modelo](docs/operacion/PRESUPUESTO-Y-GATES.md) a 10 + 10 GiB y probó 12 escenarios en dos versiones de Terraform. Persisten los límites de CLI y proveedor para EBS Multi-AZ, costo total, capacidad ARM y recuperación operativa. Sin despliegue.
- **Continuidad de T-029:** `4b0b6df` ensayó la espera de confirmación, interrupción, promoción y lectura de PostgreSQL en AMD64 y ARM64 emulado con datos sintéticos. `3055372` comparó cinco alternativas en Terraform con seis tarifas públicas verificadas desde AWS CLI y nueve pruebas de plan. Ver [costos](docs/operacion/PRESUPUESTO-Y-GATES.md) y [límites del ensayo](docs/operacion/runbooks/recuperacion-local.md). No hay conmutación de producción ni gasto adicional autorizado. G10–G12 permanecen abiertos.
- **Punto de recuperación:** `e5bb5f4` verificó la posición WAL reproducida y la identidad del clúster en Docker AMD64 y ARM64 emulado, con y sin incidente. Pasaron los cuatro [ensayos locales](docs/operacion/runbooks/recuperacion-local.md). El control negativo de WAL ausente aplica al modo normal. G10–G12 siguen abiertos.
- **Contrato de I01.04:** [runbook de recuperación local](docs/operacion/runbooks/recuperacion-local.md) entrega copia y WAL verificables desde custodia local separada. Este corte se integra como excepción por la dependencia técnica de T-032. G11 operativo y el cierre del módulo siguen pendientes.

### T-010 — A05-T — Temporal y recurrencias

- **ID:** T-010
- **Assignee/Machine:** A
- **Ficha de origen:** [A05-T](docs/gobierno/tareas/A05-T.md) · F03 · P1
- **Objetivo:** Completar las reglas de fecha, hora y zona efectiva, las recurrencias, su edición por ámbito y los cruces temporales.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/civil-temporal.ts`, `apps/backend/src/civil-appointment-dates.ts`, `apps/backend/src/civil-recurrence.ts`, `apps/backend/src/civil-series-*.ts`, `apps/backend/src/timed-appointment-service.ts`, `apps/backend/src/timed-appointment-service.test.ts`, `apps/backend/src/civil-appointment-edit.ts` (derivado de ficha A05-T).
- **Contratos compartidos por confirmar:** Comprobar si las recurrencias requieren cambios en Prisma o en la composición HTTP.
- **Dependencias:** T-009 (A05)
- **Condiciones de la ficha:** Aplicar H2 y medir el límite de expansión antes de integrar.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07) Extremos inclusivo/exclusivo, DST explícito, día completo ocupado por defecto, conteo y preservación de ocurrencias pasadas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol.
- **Estado:** DONE local sobre T-009 (`f624dd7`). Contrato de propietario autorizado y limitado al [laboratorio de series](docs/producto/TEMPORAL-Y-RECURRENCIAS.md#contrato-local-de-series-civiles-de-t-010). El servicio ordinario conserva la denegación sin custodia. Verificar integración de clientes por separado.
- **Evidencia funcional.** En `d0c41ed`, Windows y Node 24.22.3, `pnpm exec vitest run apps/backend/tests/civil-series.test.ts --coverage` pasó 5 casos. AP169–176 y AP252–256 en el alcance local de intervalos, nominal, ventana, DST y ancla individual. En una ejecución se expandieron 1000 fechas en 1,003 ms y se comprobó el corte al explorar 10 000 posiciones sin coincidencias. Medición local sin umbral de producto. La regresión independiente de series, citas temporizadas y creación civil NLU pasó 17/17 en `7567c72`.
- **Persistencia y protección.** PostgreSQL 18.7 en Docker AMD64 con 76 migraciones. `pnpm exec vitest run --config infra/recovery/local/vitest.rpo.config.mjs --coverage` pasó 65/65 en `d0c41ed`. Se retiró el borrador activado de sus rutas tras detectar que aún se podía editar. AP177, AP179, AP256, AP1189 y AP1191 en el flujo local de propietario con acceso ajeno rechazado, confirmación renovada ante cruce, tres ámbitos, excepción movida y reintento idempotente. Tras retirar el origen se recuperaron cinco ocurrencias, cinco revisiones de serie, diez de cita y categoría y seis recibos. La matriz inicial ARM64 emulada `pnpm --filter @agenda-virtual/backend exec tsx ../../infra/recovery/local/verify-agenda-recovery.mts linux/arm64 after series` recuperó cinco ocurrencias, nueve revisiones de cita y cinco recibos antes de ampliar la prueba de movimiento individual. Cero confirmaciones perdidas en ambos ensayos.
- **G05 incremental.** V8 de ambas campañas con `--coverage.include` para las ocho fuentes TypeScript modificadas. Se combinaron contadores por posición sin duplicar fuentes. Líneas nuevas frente a `f624dd7` según inicio del contador, 205/228 sentencias, 143/175 ramas, 29/29 funciones y 193/208 líneas. Archivos completos 72,96 %, 65,16 %, 93,55 % y 76,53 % respectivamente. Agregación global PARTIAL hasta I02.
- **Límites.** La edición de serie abarca título, motivo y lugar. La selección mensual personalizada se valida por separado. A06 verifica aprobación de asistente, acuses AP178 y entrega de avisos. Ninguna de estas operaciones se activa al editar una serie. La comparación de citas antiguas sin zona sigue siendo conservadora. G11 operativo y publicación pendientes.
- **Programación independiente:** 01/03 · Calendario civil, zona y expansión acotada en funciones puras.
- **Rutas del corte:** `apps/backend/src/civil-temporal.ts`, `apps/backend/src/civil-recurrence.ts`.
- **Aceptación local:** Nominal 29/02 recuperado, intervalos semiabiertos, DST exige elección y sin duplicar conteo.
- **Integración y validación:** Aplicar H2 sobre A05 para persistir, validar series y proteger historia.
- **Subtareas de la ficha**
  - A05-T.01. Zona efectiva y DST
  - A05-T.02. eventos sin hora/all-day
  - A05-T.03. recurrencias y excepciones
  - A05-T.04. edición por ámbito
  - A05-T.05. cruces y recordatorios temporales
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- **Reserva:** Máquina A creó `refs/heads/lease/T-010` el 2026-12-16T05:27:00Z sobre `296c621a2c342dbe5028dc674e4575b6f2c7ba4c`. Git confirmó `[new branch]`.
- **Ampliación L.** A05-T.01–05, único escritor Máquina A. Autorizado el contrato local de activación y edición por propietario con confirmación, versión, idempotencia y ventanas acotadas. En `apps/backend/src/`, usar `civil-series-operations.ts`, `civil-series-drafts.ts`, `civil-series-drafts-http.ts`, `civil-series-change-plan.ts`, `civil-series-projection.ts`, `civil-series-inspection.ts` (excluir borradores activados), `civil-recurrence.ts`, `civil-temporal.ts` y `civil-appointment-dates.ts`. Pruebas propias en `apps/backend/tests/civil-series.fixture.ts`, `apps/backend/tests/civil-series.test.ts` y composición del consumidor en `infra/recovery/local/verify-agenda-recovery.mts`. Documentar el contrato en `docs/producto/TEMPORAL-Y-RECURRENCIAS.md`. AP169–179, AP252–255 y AP1189/1191 en PostgreSQL local, sin cambiar la autoridad RPO ni contratos compartidos. Medir expansión, preservar historia, exigir sesión y titular y validar con datos ficticios. Sin activar avisos de A06, servicio ordinario ni producción.

### T-009 — A05 — Agenda manual

- **ID:** T-009
- **Assignee/Machine:** A
- **Ficha de origen:** [A05](docs/gobierno/tareas/A05.md) · F03 · P0
- **Objetivo:** Completar la agenda manual personal y laboral, con operaciones sobre citas, búsqueda, historial y restauración.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/calendar-repository.ts`, `apps/backend/src/owned-agenda-http.ts`, `apps/backend/src/owned-appointment-search-http.ts`, `apps/backend/src/tolerant-search-http.ts`, `apps/backend/src/categories*.ts`, `apps/backend/src/custom-modalities*.ts`, `apps/backend/src/timed-appointment-http.ts`, `apps/backend/src/timed-appointment-mutation.ts`, `apps/backend/src/timed-appointment-service.ts`, `apps/backend/src/civil-appointment-service.ts`, `apps/backend/src/recoverable-appointments.ts`, `apps/backend/src/appointment-soft-delete.ts` (ficha A05) y `apps/backend/tests/agenda-rpo-rollback.integration.test.ts` (prueba propia del corte registrada conforme a L antes de editarla).
- **Rutas ratificadas del módulo:** `apps/backend/src/historical-correction.ts`, `apps/backend/src/civil-historical-correction.ts` y sus pruebas homónimas. Solo para correcciones históricas auditadas.
- **Contratos compartidos por confirmar:** Comprobar si el wire o los índices requieren Prisma o `apps/backend/src/application-http.ts`.
- **Dependencias:** T-008 (A04)
- **Condiciones de la ficha:** Wire, índices, validación temporal mínima. Sin introducir suposiciones sobre campos pendientes.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07) CRUD autorizado, restauración sin reactivar asignaciones/avisos, búsqueda aislada, correcciones históricas auditadas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE en alcance local de A05 tras T-032 (`6ad168a`). No habilita el servidor ordinario sin protección verificable. G11 operativo exige conservar el RPO de una hora y verificar el entorno real por separado.
- **Verificación del cierre.** Windows, Node 24.22.3, PostgreSQL 18.7, Docker y 76 migraciones con datos ficticios. En `242e16d` pasaron 65 pruebas mediante `pnpm exec vitest run --config infra/recovery/local/vitest.rpo.config.mjs --coverage` con las ocho fuentes del cambio en `--coverage.include`. En AMD64 se verificaron CRUD, las dos clases de cita, restauración privada sin reactivación, correcciones con historial, rechazo de otra cuenta, cruces y reintentos, categorías y modalidades. La baja por privacidad canceló la solicitud pendiente y conservó una auditoría al recuperar la base. AP1095, AP1096 y AP1098 PASS local. AP1099 PASS para contención y vencimiento bajo bloqueo y para ID ausente. Purga física NO EJECUTADA.
- **Recuperación de agenda.** Con las fuentes de agenda de `aed1cc1` el ensayo base `pnpm --filter @agenda-virtual/backend exec tsx ../../infra/recovery/local/verify-agenda-recovery.mts linux/arm64 after` pasó en ARM64 emulado. Cero escrituras confirmadas perdidas, cuatro revisiones, tres recibos de mutación, una asignación retirada, un aviso cancelado y reintento 200. AP1189 y AP1191 PASS para agenda local con bloqueo por revocación. Otros consumidores conservan sus propios gates. Cruces entre fecha civil y hora con margen conservador hasta T-010.
- **G05 incremental.** V8 en líneas añadidas frente a `6ad168a` por inicio del contador instrumentado, 50/51 sentencias, 31/34 ramas, 8/8 funciones y 48/48 líneas. Cobertura de las ocho fuentes completas 39,97 %, 35,96 %, 47,15 % y 41,80 % respectivamente en esta campaña. G05 global PARTIAL hasta I02.
- **Ampliación L previa de A05.02 y A05.05:** único escritor Máquina A. Dentro de `apps/backend/src/`, registrar `civil-appointment-edit.ts`, `civil-appointment-deletion.ts`, `civil-appointment-privacy.ts` y `appointment-privacy.ts` para conectar los consumidores al coordinador y preservar el historial y la privacidad. Pruebas propias de agenda en el ensayo `infra/recovery/local/verify-agenda-recovery.mts` para probar la integración con T-032. Solo composición y aserciones del consumidor, sin cambiar custodia, guard, infraestructura ni contratos compartidos. AP1095–1096, AP1098–1099 y AP1189/1191. Series y comparación temporal completa siguen en T-010. Sin purgas ni datos reales.
- **Reserva propia revalidada:** PR #82 integrado como corte parcial. Liberar la reserva de T-009 y la de migraciones al verificar la fusión.
- **Autorización de privacidad:** el propietario autorizó `apps/backend/prisma/migrations/20261216000200_privacy_cancellation/migration.sql` y su verificación local para P2. Mantener solicitudes y auditar sin reactivar accesos. El ensayo propio de A05 usa `apps/backend/tests/agenda-protected.fixture.ts` para datos ficticios, cruces, caducidad, catálogo, histórico y privacidad. Documentar el intercambio de confirmación de P3/P144 en `docs/backend/ELIMINACION-LOGICA.md`. Sin cambios a Prisma Client ni a producción.
- **Regresión A05.02/A05.03/A05.05:** Máquina A verifica con PostgreSQL Docker y datos ficticios la reversión de actividad de sesión cuando una mutación de agenda devuelve indisponibilidad RPO. Conserva el contrato HTTP actual.
- **Subtareas de la ficha**
  - A05.01. Agenda personal/laboral
  - A05.02. CRUD y privacidad
  - A05.03. categorías/modalidades
  - A05.04. filtros y búsqueda
  - A05.05. histórico, restauración y eliminación lógica
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- Lease confirmado por A en `origin` el 2026-12-16T01:35:58Z sobre `c6dc180`.
- **Antecedentes anteriores a T-032.** Evidencia sobre `c6dc180`, Windows, Node 24.22.3 y PostgreSQL 18.7 en Docker AMD64 con 74 migraciones. Fixtures descartables con dos cuentas y tres citas. El ensayo `node --experimental-transform-types --import <resolver> <fixture>` contra HTTP local devolvió 200 en lista y búsqueda propias excluyendo citas ajenas y eliminadas, 400 en cursor de agenda ajena, 404 en vista previa ajena y 401 para sesión revocada con ETag anterior. AP1088 con evidencia del alcance comprobado.
- Borrado y restauración devolvieron 503 `TRANSITION_UNAVAILABLE` y conservaron versiones, baja lógica y ausencia de recibos. Evidencia del bloqueo seguro al faltar protección de RPO. AP1098/AP1099 de restauración efectiva y reactivación permanecen NO EJECUTADOS.
- **Revalidación ARM64:** sobre `ca11dd2`, base `296c621`, Node 24.22.3 y PostgreSQL 18.7 en Docker ARM64 emulado con 74 migraciones. La búsqueda HTTP repitió las mismas páginas de 50 y 2 citas propias ficticias, no incluyó la cita privada ajena y devolvió 400 al recibir su cursor. Una consulta con texto presente solo en un comentario devolvió cero coincidencias. AP285 y AP1088 tienen evidencia local de estos casos. La prueba volvió a observar 503 sin mutación en borrado/restauración y 401 al revalidar después de revocar la sesión. AP1098/AP1099 de restauración efectiva quedan NO EJECUTADOS hasta disponer de autoridad verificable en T-032.

- **Corte parcial de denegación RPO:** T-032 sigue siendo una dependencia técnica para cerrar las escrituras. El corte `f60fda2` corrige el efecto persistido de las peticiones ya denegadas y puede integrarse con los controles G4 aplicables mientras A05 conserva su bloqueo y la reserva de Máquina A. La prueba dirigida falló inicialmente en los 11 casos por actualizar la actividad de la sesión. Pasó los 11 casos en PostgreSQL 18.7 Docker AMD64 y ARM64 emulado, con 74 migraciones y datos ficticios. La creación por HTTP conservó el 503 y una consulta autorizada posterior conservó el registro de actividad. AP1189 conserva evidencia local parcial. AP1098 y AP1099 siguen pendientes de la autoridad de escritura.

### T-032 — Seguridad — Autoridad durable de escritura

- **ID:** T-032
- **Assignee/Machine:** Máquina A.
- **Ficha de origen:** [ADR R](docs/decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md) · transversal A03/A04 e I01. No añade un módulo ni un PR por subtarea.
- **Objetivo:** Verificar protección local mediante copia, cadena WAL, identidad, generación, vigencia y revocación transaccional.
- **No objetivos:** Habilitar producción, eludir denegación, modificar seguridad ajena al ADR, aplicar infraestructura o restaurar datos reales.
- **Archivos permitidos:** `apps/backend/src/rpo-write-authority.ts`, `apps/backend/src/rpo-evidence.ts`, `apps/backend/tests/rpo-*.test.ts`, `infra/recovery/local/**` y `docs/operacion/runbooks/autoridad-rpo.md`. Con leases separados, `apps/backend/prisma/schema.prisma` y una migración nueva aditiva en `apps/backend/prisma/migrations/**`. No reescribir migraciones anteriores.
- **Dependencias:** T-007 y T-008 integrados localmente. Esperar contrato local verificable de T-029 (I01.04) con SHA, entorno y custodia separados. No exigir SKU, DNS, financiación AWS ni el cierre productivo de I01.
- **Criterios de aceptación:** G01–G07 aplicables y ensayo local G11 según ADR. Evidencia de denegación, carrera, caducidad durante espera, PITR, reconciliación y commit positivo ficticio sin dobles del guard. Producción se valida en I01/I02. Los parámetros candidatos requieren medición.
- **Comando de verificación:** `pnpm verify` y pruebas del ADR en entorno aislado. Consultar [evidencia y límites](docs/operacion/runbooks/autoridad-rpo.md).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol.
- **Estado:** DONE en el alcance local del ADR. La activación productiva, la recuperación operativa G11 y la habilitación de cada consumidor conservan sus gates. Ver [pruebas y límites](docs/operacion/runbooks/autoridad-rpo.md#confirmación-http-y-recuperación-de-agenda).
- **Verificación local:** En `a1a8567` pasaron creación, reintento, edición, borrado, restauración y recuperación tras retirar el origen en PostgreSQL 18.7 Docker AMD64 y ARM64 emulado. Cero escrituras confirmadas perdidas, ningún aviso ni acceso reactivado. En ambos órdenes de revocación se comprobó contención real. La campaña `625907a` reunió 65 pruebas con las dos fuentes por encima del 93 % por indicador. G11 operativo sigue pendiente.
- **Antecedentes de los cortes previos:** Evidencia PARTIAL en Docker PostgreSQL 18.7 AMD64 y ARM64 emulado. Firma y revocación serializada pasan en `ebafad8`. En `d47b189`, PITR reproduce el retorno de la generación anterior y el verificador rechaza su atestación al cambiar la línea temporal o la época. En `ff04492`, el reloj actual de PostgreSQL detecta el vencimiento tras esperar la fila de autoridad. La auditoría del orden identifica bloqueos antes de admitir en los consumidores. El ensayo de agenda confirma denegación de creación sin efectos de negocio y revalidación de 304. En `2b4214a`, una fila de autoridad ausente impide confirmar la revocación y dos revocaciones simultáneas se conservan. En `fcd701f`, el registro firmado sobrevive a la eliminación del origen y se reconcilia una sesión ficticia restaurada. En `077bfb6` se reconcilia también el vínculo revocado, se deniega una revisión incompatible sin cambios y se conserva el vínculo de control. En `7781664`, las rutas reales contra PostgreSQL restaurado devuelven 401 a la sesión revocada, 404 al asistente desvinculado y 200 a los controles. AP545 verificado para esos flujos locales. En `47be11d` se reconcilian un aviso ficticio vencido y un intento incierto, con un aviso futuro como control y AP1193 verificado en el ensayo local. Queda resolver la escritura de actividad de sesión previa al guard. En `1075376` se confirmó que esperar réplica y cancelar la espera pueden dejar commit local sin réplica, incluso después de los timeouts configurados. En `c94be76` se verificaron dos revocaciones push en la base restaurada. Se retiraron los campos del token, el control siguió activo y el router móvil repitió la revocación sin duplicar la auditoría. En `9f61cb9` se observó que la sincronización local del WAL puede superar el timeout de transacción y confirmar después, aun sin réplica. En `21f6d57` se verificó la cadena WAL completa hasta el marcador y se rechazaron copias con un segmento intermedio ausente o dañado antes del arranque. En `651c2f5` la hora recuperable quedó vinculada a un marcador confirmado y recuperado. El marcador posterior quedó fuera del punto restaurado y no adelantó la evidencia. En `1f7de42` se recuperó la escritura ficticia después de terminar su proceso antes de fdatasync, sin que el cliente recibiera COMMIT. Cortar la conexión conserva un resultado incierto. En `e71f2d1`, la migración aditiva preservó la revocación existente. Al revocar se invalidan digest y vencimiento sin perder época, secuencia ni hora recuperable. Pasaron 27 casos de integración Docker en AMD64 y ARM64 emulado con paridad Prisma. En `0514b8f` el verificador rechazó una atestación anterior al punto conservado fuera de la base. AMD64 y ARM64 emulado restauraron la secuencia 1 y verificaron la 2 en el registro firmado. Faltan la integración del protocolo confirmado en el CRUD y la reconciliación completa de sus caminos. El backend conserva la denegación y Máquina A conserva el lease. T-007 y T-008 integrados. El [contrato I01.04](docs/operacion/runbooks/recuperacion-local.md) está en `296c621` y aporta el ensayo `66eb9f2`. Las reservas de contratos, los criterios transaccionales y el cierre operativo conservan sus condiciones.
- **Registro de evidencia:** `7c4fa70` verifica la publicación externa y registra su punto en PostgreSQL bajo bloqueo exclusivo. La caducidad durante la espera, la repetición concurrente y una generación revocada se verifican en integración con datos ficticios. Sigue pendiente conectar la custodia autenticada al verificador operativo y acreditar el commit de negocio.
- **Custodia autenticada local:** `3e9fafa` registró la evidencia del marcador archivado desde un volumen independiente de solo lectura en Docker AMD64 y ARM64 emulado. Dos claves Ed25519 vinculan la atestación y el recibo de custodia. La publicación alterada y la repetición se rechazaron. La prueba conserva la denegación y queda pendiente el commit de negocio.
- **Renovación local:** `0c017e4` encadena dos publicaciones por el digest anterior y serializa la actualización del volumen de custodia. PostgreSQL pasó ambos órdenes de la carrera entre renovación y revocación y rechazó reemplazar evidencia caducada. El guard conserva la denegación y el cierre sigue sujeto a la garantía hasta el commit de negocio.
- **Borrado lógico tras PITR:** `c6d6387` aplica desde el diario firmado la baja de una cita ficticia restaurada. Retira su asignación y cancela el aviso pendiente. La prueba rechaza discrepancias, no duplica el comprobante y verifica que las rutas devuelvan 404 para la cita eliminada y 200 para el control. AP1154 conserva evidencia parcial para este caso.
- **Respuesta de commit perdida:** `9732f66` confirma el resultado por el XID y el comprobante de idempotencia tras reiniciar el mismo PostgreSQL de ensayo. Distingue rollback y conflicto, conserva como indeterminado el resultado sin comprobante o con otra línea temporal y verifica que solo se recupera una entrada de outbox.
- **Commit preparado:** `d8916f9` acredita que se puede revertir antes de ordenar el commit. Una vez iniciado `COMMIT PREPARED`, se observó la sincronización pendiente tras el timeout de 2 segundos y la escritura recuperada después de liberarla. La preparación sola no establece la cota durable exigida por T-032.
- **Preparaciones pendientes tras PITR:** `59af613` recupera dos transacciones preparadas con los desenlaces posteriores disponibles en el archivo. Sus efectos siguen invisibles después de promover y reiniciar. La resolución manual ficticia confirma una, revierte la otra y deja un comprobante y una entrada de outbox. Queda pendiente vincular esta resolución a una decisión autenticada y a la vigencia del guard.
- **Desenlace archivado con firma:** `a003894` recupera los desenlaces del origen con decisiones firmadas y vinculadas al archivo, GID y XID. Pasó en Docker AMD64 y ARM64 emulado. El ensayo deniega alteración, ausencia e incompatibilidad de la decisión. Queda pendiente la decisión previa al commit y su vigencia hasta la escritura durable.
- **Decisión previa al commit del origen:** `4453a61` recuperó una escritura ficticia, un comprobante y una entrada de outbox desde el WAL preparado y una decisión firmada. El origen quedó con ambas transacciones pendientes. La prueba pasó en Docker AMD64 y ARM64 emulado con PostgreSQL 18.7. Rechazó una autorización vencida, una generación incompatible y una publicación sin confirmación. Falta demostrar la garantía hasta el commit durable y la carrera con revocación real.
- **Reintento de reconciliación archivada:** `75e3669` retomó el commit tras reiniciar con el rollback ya resuelto. Un segundo reinicio y el reproceso conservaron una escritura, un comprobante y una entrada de outbox. Una decisión contradictoria detuvo el proceso sin resolver la otra preparación. Pasó en PostgreSQL 18.7 Docker AMD64 y ARM64 emulado. El reintento en ARM64 completó ambos ensayos tras recuperar la emulación de Docker Desktop.
- **Cita confirmada y reconciliada:** `e7318c2` recuperó desde WAL una cita ficticia confirmada después de la copia base, su solicitud, auditoría, revisión y dos asignaciones con el mismo XID. El ensayo pasó con 75 migraciones en PostgreSQL 18.7 Docker AMD64 y ARM64 emulado. Después de reconciliar, las rutas devolvieron 200 al asistente vigente, 404 al desvinculado y 401 a la sesión revocada. La escritura por SQL de laboratorio deja pendientes la admisión del CRUD ordinario y la cota durable.
- **Criterio autorizado:** antes de responder éxito se verifica la escritura en WAL y su decisión firmada desde custodia independiente. RPO de una hora y G11 se conservan. El cierre exige componer el mecanismo con el CRUD ordinario y serializar publicación y revocación.
- **Confirmación con custodia:** `b3be31e` y `bcfbe31` verifican WAL y dos firmas antes del 201 del ensayo aislado. Rechazan falta, alteración, vencimiento y generación incompatible. La recuperación posterior al plazo reaplica solo la decisión duradera anterior. Quedan pendientes el coordinador del CRUD y las carreras reales de revocación.
- **Reserva:** Máquina A creó `refs/heads/lease/T-032` el 2026-12-16T05:17:48Z en `296c621a2c342dbe5028dc674e4575b6f2c7ba4c`. Git confirmó `[new branch]`.

### T-008 — A04 — Identidad y autorización

- **ID:** T-008
- **Assignee/Machine:** A
- **Ficha de origen:** [A04](docs/gobierno/tareas/A04.md) · F02 · P0
- **Objetivo:** Completar registro, inicio de sesión, sesiones, revocación y recuperación, reutilizando la evidencia integrada.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/src/registration-*.ts`, `apps/backend/src/login-*.ts`, `apps/backend/src/complete-login.ts`, `apps/backend/src/password-*.ts`, `apps/backend/src/session-http.ts`, `apps/backend/src/session-refresh.ts`, `apps/backend/src/session-revocation.ts`, `apps/backend/src/recovery-*.ts`, `apps/backend/tests/registration-*.integration.test.ts`, `apps/backend/tests/login-*.integration.test.ts`, `apps/backend/tests/complete-login.integration.test.ts`, `apps/backend/tests/session-*.integration.test.ts`, `apps/backend/tests/recovery-*.integration.test.ts` (derivado de ficha A04).
- **Contratos compartidos por confirmar:** Comprobar si la persistencia o la composición HTTP pendientes requieren Prisma o `apps/backend/src/application-http.ts`.
- **Dependencias:** T-007 (A03)
- **Condiciones de la ficha:** Procedimiento excepcional, criptografía, topología de sesión y verificación jurídica para datos reales. No bloquear flujo local ficticio no afectado.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07) Pruebas de aislamiento multiowner, revocación, single-flight, recuperación segura y límites OTP. Ningún acceso sin autorización.
- **Comando de verificación:** `pnpm verify` y `pnpm test:integration` con PostgreSQL aislado y ficticio.
- **Modelo sugerido:** GPT-6.2 Sol (high). GPT-6 Astra solo como apoyo de escalado para decisiones críticas.
- **Modelo asignado por el orquestador:** (pendiente)
- **Estado:** DONE. Cierre del alcance HTTP local aprobado el 2026-12-15. Registro, LOGIN, sesiones, emisión y regeneración de códigos y recuperación ordinaria verificados con datos ficticios.
- **Subtareas de la ficha**
  - A04.01. Registro/verificación e invitaciones
  - A04.02. contraseña y LOGIN OTP
  - A04.03. sesiones/refresh/CSRF
  - A04.04. revocación y permisos
  - A04.05. recuperación y operaciones sensibles
- Autorizado: procedimiento excepcional, criptografía y topología de sesión en el flujo local ficticio no afectado. No autorizado: tratamiento de datos reales. Verificación jurídica para datos reales: pendiente decisión humana.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- Lease confirmado por A en `origin` el 2026-12-16T01:12:26Z sobre `f3203e1`.
- Ejecutor GPT-6.2 Sol, revisión y gates con GPT-6 Luna. Código verificado en el commit `c183569` (base `f3203e1`). PostgreSQL 18.7, 74 migraciones, 158/158 integración AMD64 y 5/5 recuperación HTTP ARM64 emulado. AP109/AP1131 aportan evidencia de emisión única y digests, AP1132 de rotación y rechazo de comprobante ajeno, AP110 y AP489 de consumo concurrente, revocación y LOGIN posterior. El ensayo no instrumentó logs operativos.
- Contrato local `POST /api/v1/auth/password/recover` con cuerpo estricto `{email, code, password}`. Requiere inyección de admisión por identidad e IP antes de hash y consulta. Devuelve `202` vacío para solicitudes bien formadas, incluidas cuenta ausente, código inválido y admisión denegada. Entradas inválidas tienen `400` y fallos del servicio `503`. La transacción consume el código bajo lock de cuenta, cambia el hash e invalida sesiones, desafíos y comprobantes de esa cuenta. LOGIN completo emite las nuevas cookies.
- Alcance aprobado. La recuperación excepcional permanece deshabilitada. Antes de habilitar cada operación se conservan el cambio de correo y contraseña desde sesión, la conexión a la admisión operativa y verificación de tiempos de respuesta, y los controles para datos reales. El flujo local usó admisión y correo ficticios, sin cambios de esquema ni contrato de sesiones.

### T-007 — A03 — Modelo físico y persistencia

- **ID:** T-007
- **Assignee/Machine:** A
- **Ficha de origen:** [A03](docs/gobierno/tareas/A03.md) · F02 · P0
- **Objetivo:** Completar el modelo físico y la persistencia, con restricciones relacionales, migraciones aisladas y pruebas transaccionales.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/migrations/**`, `apps/backend/tests/persistence.integration.test.ts`, `apps/backend/tests/links.integration.test.ts` (derivado de ficha A03).
- **Contratos compartidos:** A reservó `apps/backend/prisma/schema.prisma` para T-007. Las 74 migraciones de `apps/backend/prisma/migrations/**` se conservaron sin cambios.
- **Dependencias:** T-005 (A01), T-006 (A02)
- **Condiciones de la ficha:** Modelo físico y cierre local aprobados el 2026-12-15. Respaldos 30 días, logs 15 y auditoría 365. Cada módulo aprueba la retención residual y los contratos de API antes de la operación afectada.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07, G11) Agenda única por propietario, referencias y aislamiento comprobados, migración y restauración ensayadas sin datos reales.
- **Comando de verificación:** `pnpm verify` y `pnpm test:integration` con PostgreSQL aislado y ficticio.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo ejecutor:** GPT-6.2 Sol. Revisión y pruebas consolidadas con GPT-6 Luna.
- **Estado:** DONE. Modelo físico, paridad Prisma, aislamiento relacional y recuperación local verificados. G11 operativo se valida en T-029/I01 y T-030/I02. Ver [A03-EVIDENCIA](docs/operacion/A03-EVIDENCIA.md) y [PR #77](https://github.com/osbaldoXxC/angendaVirtual/pull/77).
- **Subtareas de la ficha**
  - A03.01. DONE. Revisar modelo lógico
  - A03.02. DONE. El usuario aprobó el 2026-12-15 el modelo físico de las 74 migraciones, incluidas las claves por propietario y las restricciones de PostgreSQL. Ver [ADR A03](docs/decisiones/ADR-A03-PROPUESTA.md).
  - A03.03. DONE. preparar migraciones aisladas
  - A03.04. DONE. fixtures ficticios
  - A03.05. DONE. probar transacciones, rollback e índices
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- Lease confirmado en `origin` por A a las `2026-12-16T00:10:44+00:00` sobre `d559de53e10ba6b50afcc25317d90f68391421e1`.
- Evidencia sobre `d559de5`, Windows y PostgreSQL 18.7 ficticio en Docker Linux/amd64: `prisma migrate deploy` PASS (74 migraciones); `pnpm test:integration` limitado a `persistence.integration.test.ts` y `links.integration.test.ts` PASS (14/14); `pg_dump -Fc` y `pg_restore --exit-on-error` PASS (2 usuarios, 1 agenda y 1 vínculo). AP1083–AP1088 conservan cobertura parcial de extremo a extremo y G11 queda pendiente. El contenedor desechable se retiró al terminar.
- Evidencia adicional sobre `8534ee3`: PostgreSQL 18.7 en Docker ARM64 emulado, 74 migraciones, 14/14 pruebas de persistencia y vínculos y restauración sintética PASS. `prisma migrate diff --exit-code` devolvió 2 y enumeró 47 bajas de claves foráneas al comparar hacia Prisma. La comparación fue de solo lectura. Ver [A03-EVIDENCIA](docs/operacion/A03-EVIDENCIA.md).
- Corrección verificada en `53d9291` sin modificar migraciones. En ARM64, comparación Prisma sin diferencias antes y después de restaurar, 125 FK validadas y 17/17 pruebas de persistencia y vínculos. Integración completa en AMD64, 157/157. AP1085 y AP1088 tienen evidencia de aislamiento en PostgreSQL.
- PITR local en ARM64 con WAL archivado y copia física verificada. Pérdida temporal 12 818 ms y recuperación 8574 ms. Revocaciones, baja lógica, expiración y repetición verificadas con datos ficticios.

### T-020 — ML02 — Piloto y corpus

- **ID:** T-020
- **Assignee/Machine:** A
- **Ficha de origen:** [ML02](docs/gobierno/tareas/ML02.md) · F05 · P0
- **Objetivo:** Preparar el piloto y el corpus sintético con procedencia de etiquetas, control de calidad y split por grupos.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/pilot*.py`, `packages/agenda_nlu/src/agenda_nlu/corpus5000.py`, `packages/agenda_nlu/src/agenda_nlu/grouped_split.py`, `packages/agenda_nlu/src/agenda_nlu/weak_labels.py`, `packages/agenda_nlu/src/agenda_nlu/preannotation.py`, `packages/agenda_nlu/tests/test_pilot.py` (derivado de ficha ML02). La ubicación del corpus versionado y del conjunto independiente queda sujeta a delimitar los artefactos aprobados.
- **Dependencias:** T-019 (ML01)
- **Condiciones de la ficha:** Revisión selectiva del propietario y verificación automática de cada ejemplo. Proporciones, herramientas y métricas seleccionadas con evidencia. Rige la decisión vigente sobre supervisión débil trazable y revisión selectiva del propietario.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09) Validación automática del corpus, procedencia de etiquetas y revisión selectiva del propietario, datos ficticios, conjunto de evaluación separado y versionado.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** (pendiente)
- **Estado:** DONE. [Aprobación del propietario para T-020](docs/operacion/REVISION-PROPIETARIO-ML02.md) el 2026-12-15 sobre `2bdce1f` (opción B). AP1218 queda pendiente de revisión posterior. Se habilita ML03 con supervisión débil trazable y datos sintéticos. Las etiquetas conservan `annotations_approved: false`.
- **Subtareas de la ficha**
  - ML02.01. Preparar la revisión selectiva del propietario
  - ML02.02. comparar estrategias y Label Studio/JSONL
  - ML02.03. piloto 500 y evaluación de calidad de anotación
  - ML02.04. Corpus de 5000 y revisión selectiva del propietario
  - ML02.05. split por grupos y hash
- Autorizado: proponer la ubicación del corpus y parámetros experimentales con justificación técnica. No autorizado: usar datos privados ni servicios facturables.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas y adicionales dentro del módulo. Ver autorizaciones específicas del paso 2.
- Lease confirmado en `origin` por A a las `2026-12-15T23:41:59+00:00` sobre `cf7d3451ba06d25f0c76765175f1e0013cc42c8e`.
- Evidencia en Windows, Python 3.12.4, sobre `cf7d345`: `python -m unittest discover -s packages/agenda_nlu/tests -p <archivo>` PASS para `test_pilot.py` (3), `test_preannotation.py` (3) y `test_corpus5000_holdout.py` (2). Las pruebas verifican el corpus sintético y la separación de los 502 casos del holdout, con evidencia parcial de AP887, AP889 y AP1219.

### T-006 — A02 — Fundamentos monorepo

- **ID:** T-006
- **Assignee/Machine:** A
- **Ficha de origen:** [A02](docs/gobierno/tareas/A02.md) · F01 · P0
- **Objetivo:** Completar la verificación del monorepo reproducible, con workspaces pnpm, herramientas fijadas, Docker local y CI de pruebas.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `eslint.config.mjs`, `.prettierignore`, `Dockerfile`, `compose.yaml`, `.github/workflows/verify.yml` (derivado de ficha A02).
- **Contratos compartidos por confirmar:** Comprobar si los cambios de workspaces requieren tocar tipos exportados en `packages/**`.
- **Dependencias:** T-005 (A01)
- **Condiciones de la ficha:** Auditar estructura real, Node 24 LTS, versiones, ARM64 y permisos de instalación.
- **Criterios de aceptación:** (G01, G02, G03, G04, G05, G06, G07) Entorno limpio reproducible y scripts documentados, typecheck/lint/tests aprobados, CI sin deploy ni secretos.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** (pendiente)
- **Estado:** DONE. Verificación del monorepo completada en Windows y Docker Linux ARM64 emulado. G05 global sigue en I02.
- **Subtareas de la ficha**
  - A02.01. Auditar versiones exactas y skills
  - A02.02. diseñar workspaces pnpm
  - A02.03. configurar TS lint y formato
  - A02.04. preparar Docker local y CI solo pruebas
  - A02.05. verificar lockfiles y arranque
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.
- Lease confirmado en `origin` por A a las `2026-12-15T23:25:09+00:00` sobre `2e6e6747f6f6471e879e754262866b31553fc870`.
- Evidencia sobre `4abf029`: en Windows, `pnpm verify`, `pnpm format:check` y `pnpm test:e2e` PASS. En Linux ARM64 emulado, `docker compose -p agenda-t-006-arm64 run --build --rm verify` PASS tras recuperar el espacio y reiniciar WSL. AP652 comprobado en emulación; ARM64 nativo NO EJECUTADO. AP1224 global sigue parcial.

### T-004 — [pruebas/integración] Actualizar fixtures y contratos de integración de autenticación (29 fallos Linux) — [PR #61](https://github.com/osbaldoXxC/angendaVirtual/pull/61) · [5a67435](https://github.com/osbaldoXxC/angendaVirtual/commit/5a67435) (fix Windows)

- **Assignee/Machine:** A
- **Objetivo:** resolver los 29 fallos de integración de autenticación que bloquean el CI Linux del PR #61, distribuidos en cuatro archivos.
  - `apps/backend/tests/complete-login.integration.test.ts` (1 fallo). La expectativa está desactualizada. El contrato vigente devuelve `{ status: 'selection-required', sessions }`.
  - `apps/backend/tests/recovery-reauth.integration.test.ts` (13 fallos). Los fixtures omiten el `requestId` obligatorio.
  - `apps/backend/tests/registration-http.integration.test.ts` (4 fallos). El fixture HTTP no proporciona `channel` ni `admit`.
  - `apps/backend/tests/registration-service.integration.test.ts` (11 fallos). Falta `admit` en el fixture y la IP en las operaciones.
- **No objetivos:** no modificar código productivo de autenticación (`login-http`, `recovery-reauth`, `registration-*`, `auth-http-boundary`), debilitar validaciones de seguridad, eliminar pruebas ni añadir skips sin justificación. No tocar `schema.prisma`, migraciones ni configuración de seguridad. No añadir dependencias.
- **Archivos permitidos:** exclusivamente los cuatro archivos de prueba anteriores. Si un fallo nuevo requiere tocar otro archivo, detenerse y reportarlo.
- **Criterios de aceptación:**
  1. Las 29 pruebas afectadas pasan.
  2. Revisar una por una las aserciones negativas de OTP incorrecto, replay, lockout, expiración y revocación. Confirmar que cada una pasa por el comportamiento declarado en su nombre y descartar rechazos por causas ajenas.
  3. Confirmar el contrato de `complete-login` contra `login-http.ts` y `auth-http-boundary.ts` antes de cambiar la expectativa.
  4. Conservar todas las garantías de seguridad sin relajar ninguna validación.
  5. `pnpm verify`, `pnpm test:integration` y `pnpm test:coverage:all` pasan con PostgreSQL sintético en Linux y Windows.
- **Comando de verificación:** `pnpm verify && pnpm test:integration && pnpm test:coverage:all`
- **Modelo sugerido:** GPT-6.2 Sol, esfuerzo high. Escalar a GPT-6 Astra solo si aparece una contradicción crítica de seguridad entre servicio y prueba.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol, esfuerzo high.
- **Estado:** DONE. Los 29 fallos quedaron resueltos en el [PR #62](https://github.com/osbaldoXxC/angendaVirtual/pull/62), integrado en `develop` mediante el PR #61 (`26bd6ee`). [CI de Linux y Windows aprobada](https://github.com/osbaldoXxC/angendaVirtual/actions/runs/49633114663).
- **Nota de riesgo:** si al corregir los fixtures aparecen fallos que apuntan a la lógica productiva de autenticación, detener T-004 y abrir T-005 con el diagnóstico. No corregir lógica de autenticación dentro de T-004.

### F-000 — [fundacional] Dejar `pnpm verify` en verde
- **Objetivo:** resolver los cuatro fallos de tests web que impiden que `pnpm verify` termine en verde, sin borrar ni desactivar tests sin justificación.
- **No objetivos:** no implementar T-001/T-002/T-003; no tocar schema.prisma, migraciones ni configuración de seguridad; no añadir dependencias sin autorización.
- **Archivos permitidos:** los cuatro archivos de test que fallan, la configuración de Vitest/Playwright de `apps/web` y `apps/web/package.json` si hace falta un script.
- **Criterios de aceptación:** `pnpm verify` en verde; los cuatro archivos pasan o quedan correctamente marcados como skip con justificación escrita en el PR; ningún test se elimina sin justificación.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.1 Sol; escalar a GPT-6 Astra solo si Sol no resuelve un fallo de configuración de Playwright.
- **Estado:** DONE. `pnpm verify` terminó con código 0. Vitest registró 219 pruebas aprobadas y 41 omitidas. Las 9 pruebas web pasaron con `node:test`, incluidas las 3 de Edge con `playwright-core`.

### F-001 — [fundacional] Poblar y refinar el tablero desde el plan maestro

- **ID:** F-001
- **Assignee/Machine:** —
- **Objetivo:** Registrar las 27 tareas y sus 142 subtareas en el tablero y revisar las rutas autorizadas en sus fichas.
- **No objetivos:** Implementación de los módulos, cambios de contratos y asignación de rutas por inferencia.
- **Archivos permitidos:** `TASKS.md`.
- **Criterios de aceptación:** Cada tarea tiene una entrada trazable con dependencias y gates. Las fichas que carecen de rutas editables explícitas quedan identificadas como incompletas y sus tickets bloqueados.
- **Comando de verificación:** `git diff --check` y `pnpm verify`. Comparar en el tablero los IDs, las dependencias y las subtareas con las fichas y el plan.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Estado:** DONE. 27 tareas y 142 subtareas registradas. A01 admite solo lectura. T-006 a T-031 requieren completar la lista de archivos permitidos de sus fichas.

### T-001 — [mecánico] Generar tests unitarios para validación de solapamiento
- **Assignee/Machine:** A
- **Objetivo:** cubrir casos de solapamiento en `timed-appointment-service.ts`.
- **No objetivos:** no cambiar la lógica de negocio ni el esquema Prisma.
- **Archivos permitidos:** `apps/backend/src/timed-appointment-service.test.ts` (nuevo).
- **Criterios de aceptación:** tests pasan; `pnpm --filter @agenda-virtual/backend test` verde.
- **Comando de verificación:** `pnpm --filter @agenda-virtual/backend test` y `pnpm verify`.
- **Modelo sugerido:** GPT-6 Luna.
- **Estado:** DONE. Pruebas unitarias de confirmación de solapamientos en el [PR #66](https://github.com/osbaldoXxC/angendaVirtual/pull/66), integrado en `develop` (`ba5187f`). `pnpm verify` y pruebas del backend PASS en Windows. CI de Linux y Windows PASS sobre `211c25a`.

### T-002 — [implementación] Añadir campo `timezone` al editor de citas
- **Assignee/Machine:** B
- **Objetivo:** permitir seleccionar zona horaria en `AppointmentEditor.tsx`.
- **No objetivos:** no tocar el backend ni el schema Prisma todavía.
- **Archivos permitidos:** `apps/web/src/AppointmentEditor.tsx`, `apps/web/src/http.ts`.
- **Criterios de aceptación:** campo visible, enviado en `/api/v1/appointments/`; `pnpm verify` verde.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol.
- **Estado:** DONE. Integrado en develop mediante [PR #67](https://github.com/osbaldoXxC/angendaVirtual/pull/67). pnpm verify y CI de Linux/Windows en verde. La prueba en Edge verificó el envío de timeZone al crear la cita.

### T-003 — [arquitectura] Diseñar cifrado offline móvil
- **Assignee/Machine:** A
- **Objetivo:** documento de diseño para el cifrado offline de `apps/mobile`.
- **No objetivos:** no implementar código.
- **Archivos permitidos:** `docs/arquitectura/CIFRADO-OFFLINE.md` (nuevo).
- **Criterios de aceptación:** documento con amenazas, claves, rotación y plan de pruebas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6 Astra.
- **Estado:** DONE. Diseño candidato con amenazas, custodia de llaves, rotación, purga y plan de pruebas en el [PR #68](https://github.com/osbaldoXxC/angendaVirtual/pull/68), integrado en `develop` (`e9d3a3f`). `pnpm verify` en Windows y CI de Linux/Windows PASS sobre `6757135`. Las pruebas físicas y la habilitación siguen en S01.

### T-005 — A01 — Auditoría inicial

- **ID:** T-005
- **Assignee/Machine:** A
- **Ficha de origen:** [A01](docs/gobierno/tareas/A01.md) · F00 · P0
- **Objetivo:** Auditar en modo de solo lectura la base del repositorio, los permisos, los contratos y la trazabilidad AP.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación. Implementación, instalación y modificaciones del repositorio.
- **Archivos permitidos:** `docs/operacion/AUDITORIA-A01.md` (nuevo). El código de aplicación es de solo lectura.
- **Dependencias:** Ninguna.
- **Condiciones de la ficha:** Identidad y ruta del repositorio existente, con acceso autorizado según Git Flow. No inventar develop ni remotos.
- **Criterios de aceptación:** (G01, G02, G06, G07) Ruta y base SHA verificadas, inventario sin modificaciones, discrepancias y preguntas clasificadas, aprobación de alcance posterior. Informe escrito en `docs/operacion/AUDITORIA-A01.md` con hallazgos, riesgos y recomendaciones; `pnpm verify` verde; sin cambios en código de aplicación.
- **Comando de verificación:** `pnpm verify`. Referencia del tablero. Para A01 corresponde solo la comprobación documental de los gates de la ficha.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** (pendiente)
- **Estado:** DONE. Auditoría diferencial y salida documental `docs/operacion/AUDITORIA-A01.md` en el [PR #70](https://github.com/osbaldoXxC/angendaVirtual/pull/70), integrado por squash en `develop` (`8226568`). `pnpm verify` en OSBA y CI de Linux/Windows PASS sobre `d6e5518`.
- **Subtareas de la ficha**
  - A01.01. Identificar repo y permisos
  - A01.02. inventariar base y cambios
  - A01.03. contrastar decisiones y contratos
  - A01.04. clasificar AP y pendientes
  - A01.05. proponer alcance A02

### T-019 — ML01 — Contrato semántico

- **ID:** T-019
- **Assignee/Machine:** B
- **Ficha de origen:** [ML01](docs/gobierno/tareas/ML01.md) · F05 · P0
- **Objetivo:** Versionar el contrato semántico de intenciones, entidades y salidas y obtener la aprobación aplicable a producto.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/semantic_catalog.py`, `packages/agenda_nlu/src/agenda_nlu/semantic_bridge.py`, `packages/agenda_nlu/src/agenda_nlu/semantic_refinement.py`, `packages/agenda_nlu/tests/test_semantic_*.py` (derivado de ficha ML01).
- **Contratos compartidos por confirmar:** Comprobar si la especificación se materializa en tipos exportados en `packages/**`.
- **Dependencias:** T-005 (A01)
- **Condiciones de la ficha:** El propietario aprobó el [inventario 0.2.0-candidate](docs/ml/CATALOGO-CANDIDATO-REVISION.md) de 28 intenciones y 38 entidades para anotación y entrenamiento. La decisión se limita a la versión verificada y deja pendientes los controles de producto y la revisión de ambigüedades.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09) Catálogo intenciones/entidades aprobado y contrato sin ejecución directa, especificación versionada.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE. Catálogo 0.2.0-candidate aprobado para producto, con 28 intenciones y 38 entidades. pnpm verify, 17 pruebas Python dirigidas y CI Linux/Windows PASS. [PR #75](https://github.com/osbaldoXxC/angendaVirtual/pull/75), squash a0766a3.
- **Subtareas de la ficha**
  - ML01.01. Derivar opciones de catálogo sin aprobar por inferencia
  - ML01.02. entidades y etiquetas
  - ML01.03. schema y riesgos
  - ML01.04. casos ambiguos/desconocidos
  - ML01.05. solicitar aprobación
- Autorizado: catálogo semántico 0.2.0-candidate para producto (28 intenciones y 38 entidades). No autorizado: uso de datos privados ni publicación productiva. Se mantienen los controles de producto y la revisión de ambigüedades.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.

### T-021a — ML03 — Clasificadores clásicos

- **ID:** T-021a
- **Assignee/Machine:** B
- **Ficha de origen:** [ML03](docs/gobierno/tareas/ML03.md) · hijo de T-021. Hereda sus restricciones y gates.
- **Objetivo:** ML03.01–03.03. Preparar TF-IDF, regresión logística y CRF sobre las particiones de ML02.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/baselines.py`, `packages/agenda_nlu/src/agenda_nlu/weak_classic.py`, `packages/agenda_nlu/src/agenda_nlu/role_baselines.py`, `packages/agenda_nlu/tests/test_role_baselines.py`.
- **Dependencias:** T-020 (ML02)
- **Criterios de aceptación:** Ajustar vocabulario y modelos solo en entrenamiento. Documentar las cinco semillas antes de la campaña y conservar la huella de las particiones.
- **Comando de verificación:** `pnpm verify` y comprobaciones de la ficha en el cierre del módulo.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Lease:** `refs/heads/lease/T-021a` al reclamar.
- **Estado:** DONE. Clasificadores ajustados solo con entrenamiento. Huellas de datos y grupos verificadas y cinco semillas registradas. Entrega ae465fd, incorporada en 096960b.

### T-021b — ML03 — Validación y reporte reproducible

- **ID:** T-021b
- **Assignee/Machine:** B
- **Ficha de origen:** [ML03](docs/gobierno/tareas/ML03.md) · hijo de T-021. Hereda sus restricciones y gates.
- **Objetivo:** ML03.04–03.05. Preparar controles de fuga y reportes con las interfaces ya integradas.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/baseline_validation.py`, `packages/agenda_nlu/src/agenda_nlu/seed_experiment.py`, `packages/agenda_nlu/src/agenda_nlu/entity_report.py`, `packages/agenda_nlu/tests/test_baseline_validation.py`.
- **Dependencias:** T-020 (ML02)
- **Criterios de aceptación:** Detectar cruces de grupos y calcular media y dispersión por intención y entidad. Usar las mismas particiones y semillas que T-021a en la consolidación.
- **Comando de verificación:** `pnpm verify` y comprobaciones de la ficha en el cierre del módulo.
- **Modelo asignado por el orquestador:** subagente `tester` de B con GPT-6 Luna
- **Lease:** `refs/heads/lease/T-021b` al reclamar.
- **Estado:** DONE. Controles de fuga y reporte de F1 por etiqueta, con media y desviación poblacional. Entrega fcad956, incorporada en 9e39e17.

### T-021 — ML03 — Baseline clásico

- **ID:** T-021
- **Assignee/Machine:** B
- **Ficha de origen:** [ML03](docs/gobierno/tareas/ML03.md) · F05 · P1
- **Objetivo:** Establecer un baseline clásico reproducible para intenciones y entidades con TF-IDF, regresión logística y CRF.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/baselines.py`, `packages/agenda_nlu/src/agenda_nlu/baseline_validation.py`, `packages/agenda_nlu/src/agenda_nlu/role_baselines.py`, `packages/agenda_nlu/src/agenda_nlu/weak_classic.py`, `packages/agenda_nlu/src/agenda_nlu/seed_experiment.py`, `packages/agenda_nlu/src/agenda_nlu/entity_report.py`, `packages/agenda_nlu/tests/test_baseline_validation.py`, `packages/agenda_nlu/tests/test_role_baselines.py` (derivado de ficha ML03).
- **Dependencias:** T-020 (ML02)
- **Condiciones de la ficha:** Entorno aprobado, datos validados y parámetros experimentales.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09) Mismo split y evidencia comparable. Cinco semillas fijadas antes de campaña, media y variabilidad registradas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE. Baseline clásico consolidado. Dos campañas iguales con cinco semillas, 1.989 filas de entrenamiento y 339 de validación sintéticas. Regresión logística: 51,62 % y 45,72 % de exactitud, desviación 0. CRF: F1 micro exacto 93,97 %. pnpm verify y 11 pruebas Python PASS. Se conserva AP1218 para revisión independiente.
- **Subtareas de la ficha**
  - ML03.01. TF-IDF sin leakage
  - ML03.02. regresión logística
  - ML03.03. CRF
  - ML03.04. semillas reproducibles
  - ML03.05. reporte por intención/entidad
- Autorizado: proponer la ubicación del corpus y parámetros experimentales con justificación técnica. No autorizado: usar datos privados ni servicios facturables.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.

### T-022 — ML04 — Modelos desde cero

- **ID:** T-022
- **Assignee/Machine:** B
- **Ficha de origen:** [ML04](docs/gobierno/tareas/ML04.md) · F05 · P1
- **Objetivo:** Entrenar y comparar tokenizadores y modelos desde cero con los datos y semillas de referencia.
- **No objetivos:** Otras tareas, refactors incidentales, datos reales, herramientas sin autorización, cambios globales, publicación e infraestructura facturable sin aprobación.
- **Archivos permitidos:** `packages/agenda_nlu/src/agenda_nlu/tokenizers.py`, `packages/agenda_nlu/src/agenda_nlu/bpe_tokenizer.py`, `packages/agenda_nlu/src/agenda_nlu/models.py`, `packages/agenda_nlu/src/agenda_nlu/candidate_training.py`, `packages/agenda_nlu/src/agenda_nlu/weak_training.py`, `packages/agenda_nlu/src/agenda_nlu/training_*.py`, `packages/agenda_nlu/tests/test_weak_training.py` (derivado de ficha ML04).
- **Dependencias:** T-021 (ML03)
- **Condiciones de la ficha:** Entorno local/servicio gratuito por evaluar sin datos privados, hiperparámetros no inventados.
- **Criterios de aceptación:** (G01, G02, G03, G04, G06, G07, G08, G09) Pesos/tokenizadores desde cero, cinco semillas, reproducibilidad y benchmarking con mismos datos.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.2 Sol (high).
- **Modelo asignado por el orquestador:** GPT-6.2 Sol
- **Estado:** DONE. Comparación local de tres tokenizadores y tres arquitecturas sobre las mismas particiones de ML03. Cinco semillas por arquitectura, 15 corridas, réplica de Transformer reproducible, pnpm verify y 12 pruebas Python PASS. Campaña en 2936af2. La revisión independiente AP1218 sigue pendiente.
- **Subtareas de la ficha**
  - ML04.01. Comparar tokenizadores
  - ML04.02. BiGRU/BiLSTM
  - ML04.03. Transformer compacto
  - ML04.04. entrenamiento PyTorch
  - ML04.05. comparar resultados y recursos
- Autorizado: proponer la ubicación del corpus y parámetros experimentales con justificación técnica. No autorizado: usar datos privados ni servicios facturables.
- Autorizado por humano el 2026-12-15: rutas editables enumeradas. Ver autorizaciones específicas del paso 2.

## Plantilla de ticket

- **ID:**
- **Assignee/Machine:** (informativo. La propiedad se determina por el lease en `origin`.)
- **Objetivo:**
- **No objetivos:**
- **Archivos permitidos:**
- **Criterios de aceptación:**
- **Comando de verificación:** `pnpm verify`
- **Modelo sugerido:**
- **Modelo asignado por el orquestador:**
- **Estado:** TODO / IN_PROGRESS / BLOCKED / DONE

### T-033 — Seguridad — Dispositivos verificados en LOGIN

- Estado IN_PROGRESS · Máquina A. Solicitud directa del propietario para registro y acceso posterior en web y móvil.
- Base local 2ae3b35. Reserva de seguridad, migraciones y esquema antes de implementar. Sin cambios de APPROVAL, recuperación, límites ni verificación de contraseña.
- Rutas de backend en apps/backend/src: trusted-device.ts, login-http.ts, login-start.ts, login-service-http.ts, connected-application.ts, complete-login.ts, registration-router.ts, registration-service.ts. Prisma schema.prisma y migración 20261221000100_verified_devices. Pruebas apps/backend/tests/verified-device*.ts.
- Rutas de cliente web en apps/web/src: AgendaApp.tsx, http.ts, Registration.tsx, mensajes de acceso. Cliente móvil en apps/mobile/src: MobileApp.tsx, session/mobile-session.ts, session/secure-refresh-store.ts y pruebas de sesión. Pruebas web apps/web/tests/verified-device*.cjs. Contrato docs/backend/CONTRATO-API.md.
- Aceptación: registro válido reconoce la instalación, contraseña siempre obligatoria, dispositivo desconocido exige código correcto, cierre ordinario conserva reconocimiento, credencial cambiada lo invalida. Verificación con datos sintéticos y pnpm verify.
- Evidencia local 2026-12-21 sobre base 2ae3b35, Windows y datos sintéticos. PASS en pnpm verify (8653 Vitest aprobadas, 37 omitidas, 30 Node aprobadas), 3 pruebas de verified-device.integration.test.ts con PostgreSQL y reingreso tras logout en Edge con API del mismo origen. QA dirigida de qa_visual, 51 pruebas aprobadas. Pendientes integración y prueba nativa de SecureStore en dispositivo. Sin publicación.

#### T-033 · Verificación de acceso y aislamiento · 2026-12-21

Base de producto `c8b584b` en Windows. Cuentas, mensajes y audio sintéticos. Cambios locales de pruebas y evidencia. Sin despliegue, cambios de permisos ni modificaciones a los criterios existentes.

| Control | Evidencia local | Resultado |
| --- | --- | --- |
| Navegación privada | Edge, acceso directo a Agenda, Solicitudes, Avisos, Asistente y Configuración con cookie de dispositivo y sin sesión. La prueba de interfaz simula el rechazo del servidor. | PASS |
| API local | Con la demo sin sesión, 401 en sesiones, listado de citas, avisos propios, preferencias, vínculos, solicitudes e historial. Al retirar la cookie de acceso con refresh vigente se recuperó la sesión. Tras logout quedó solo el reconocimiento y se exigió inicio de sesión. | PASS |
| Reconocimiento | verified-device.integration.test.ts comprueba registro, contraseña, rotación, caducidad, límite de sesiones y separación de cuenta y canal con PostgreSQL. | PASS |
| Aislamiento | Pruebas de propietario de calendario y recordatorios, delegación vigente, historial privado por actor, caché antes de 304, revocación, aprobación, sincronización y restauración de feedback. | PASS |
| Entradas | Contratos de LOGIN para cuerpos JSON inválidos, campos extra, tipo de contenido y origen. Validaciones de identificadores y ámbitos de citas. | PASS en los casos cubiertos |
| Móvil y voz | Ciclo de sesión y bloqueo, revisión de WAV sintético y cierre del proceso de voz. Sin prueba física. | PASS local |

- `pnpm verify` aprobó TypeScript, ESLint, 8653 pruebas Vitest con 37 omitidas y 31 pruebas Node, incluidas pruebas de Edge.
- `pnpm test:integration --reporter=verbose --testTimeout=30000` aprobó 293 de 293 en 41 archivos. Se usaron PostgreSQL 18.7 desechable con transacciones preparadas, migraciones de Prisma, Redis 8.0.5 aislado, certificado local en el proceso Node, Vosk ES 0.42 y dos valoraciones sintéticas restauradas desde pg_dump. Se retiraron los contenedores de ensayo. Los intentos previos sin transacciones preparadas, sin confianza TLS local o con límite de cinco segundos no completaron esta campaña.
- Desde packages/agenda_nlu/tests con PYTHONPATH en packages/agenda_nlu/src, `python -B -m unittest test_dialogue_owner_sync test_dialogue_corrections test_dialogue_turn test_owner_approval test_invalid_predictions test_artifact_manifest` pasó 27 casos con el entorno ML06. Python general y el entorno reducido de la demo no tenían pycrfsuite para esas pruebas.
- Alcance parcial. No acredita cada combinación de ruta, campo y rol, dispositivos físicos, dependencias desplegadas, infraestructura ni producción. Sigue pendiente la revisión histórica del pin setuptools 78.1.0, conservado por indicación del propietario. Sin comprobación de CI remota.

### T-034 — Validación transversal y pruebas opcionales

- IN_PROGRESS · Verificado localmente, pendiente de integración · Máquina A · base 287ffac. Continuación local del trabajo de seguridad bajo la reserva contract-security ya adquirida en T-033, sin edición simultánea. Solicitud directa para validar campos y rutas y ejecutar las 37 pruebas opcionales.
- Rutas autorizadas por este alcance: apps/backend/src/auth-http-boundary.ts, apps/backend/src/request-text.ts, apps/backend/tests/request-text.test.ts, apps/web/src/AppointmentEditor.tsx, apps/web/src/ReminderPreferences.tsx, apps/backend/tests/nlu-text-turn.test.ts (solo preparación del entorno de voz), apps/backend/tests/nlu-coordinator-rpo.integration.test.ts (sincronización del reintento sintético), apps/web/tests/fixtures/nlu-local-turn.cjs (adaptador de Edge y nombres accesibles), .gitattributes (exclusivamente el formato original de metadata.json de curated-7cce87f1527a96d4 para respetar el manifiesto), TASKS.md. No cambiar aserciones, seguridad de sesión, permisos, esquemas ni modelos.
- Aceptación: validar bytes, estructura textual de JSON y parámetros sin transformar secretos, mantener los contratos de dominio, corregir los fallos reproducidos en Edge y documentar las condiciones y resultados de las pruebas opcionales.

#### Alcance y reproducción de T-034

- Windows, Node y Edge de sistema. Base 287ffac. El control común rechaza UTF-8 malformado antes de decodificar, controles incompatibles y sustitutos Unicode aislados en claves, valores y parámetros de ruta, y números no finitos. Mantiene saltos y tabulaciones del contenido, y conserva la política específica de contraseña. No escribe HTML escapado en la base. Los esquemas de dominio y la autorización continúan siendo necesarios.
- Inventario de 26 módulos Express con 132 declaraciones de ruta. De 79 manejadores POST, 78 usan readAuthJson. El de transcripción es binario, con contrato WAV y longitud acotada. Se revisó la conexión de los controles comunes, sin afirmar revisión manual de cada combinación de campo, rol y salida.
- La suite ordinaria deja 37 casos opcionales fuera. La ejecución ampliada de Vitest con `--maxWorkers=1 --reporter=verbose --testTimeout=90000` pasó 8693/8693 en 189 archivos, sin omisiones. Incluye los tres ensayos nuevos del contrato de texto. QA de apoyo en modo lectura revisó las condiciones y los tres casos.
- 21 casos de texto, 6 de voz y 1 de formulario NLU en Edge, 1 creación Python, 1 referencia a cita y 1 cierre de proceso. Definir AGENDA_SYNTHETIC_{TEXT,VOICE,BROWSER,CREATION,REFERENCE}_MODEL=1 (cinco variables), AGENDA_REFERENCE_VERSION=curated-fc5a1dce61f69c3b, AGENDA_PYTHON y AGENDA_SYNTHETIC_PYTHON con el intérprete del laboratorio en PATH, PYTHONPATH en packages/agenda_nlu/src y AGENDA_STT_SYNTHETIC_LAB con Vosk español. Usar copia aislada de ml/artifacts/weak en LOCALAPPDATA/AgendaVirtual/ML/weak y los paquetes de inferencia, incluido onnxruntime 1.32.0. Git conserva CRLF exclusivamente para el metadata.json que lo exige. Huella cotejada con artifacts.json sin cambiar el manifiesto, entrenar ni publicar.
- 2 casos de editor con PostgreSQL migrado y desechable, DATABASE_URL local agenda_test, AGENDA_ALLOW_SYNTHETIC_DB=1, AGENDA_TEST_PREPARED=1 y max_prepared_transactions=64. Otros 3 de Edge con AGENDA_I02_EDGE=1 y 1 de accesibilidad con AGENDA_W02_AXE_SCRIPT apuntando al axe.min.js 4.14.1 de huella verificada. El ensayo de conversación usa playwright-core en Edge. Se corrigieron el contraste indeterminado del icono decorativo y los blancos táctiles en preferencias sin cambiar aserciones.
- 2026-12-21. PASS en pnpm verify (TypeScript, ESLint, 8656 pruebas Vitest ordinarias y 31 Node), formato de archivos de código modificados y git diff --check. Las 37 opcionales se contabilizan únicamente en la campaña ampliada. PASS en pnpm test:integration --reporter=verbose --testTimeout=120000 con las condiciones de T-033, 293/293. En la primera campaña concurrente el sondeo previo a la señal de rotación de Redis agotó su espera. Se espera ahora la señal existente antes de hacer la misma comprobación. La demo local arrancó con la validación actualizada. Sin CI remota ni despliegue.

### W02-UX · ARI-VOZ · llamada continua web

Trabajo local solicitado en feature/W02-UX-equipo. Codex, sin publicación. Alcance permitido en TASKS.md, apps/web/src/{NluConversation,VisitVoiceTurn}.tsx, apps/web/src/{ari-call,ari-live-capture,wavMicrophone}.ts y apps/web/tests/{ari-call,ari-live-capture}.test.ts, apps/web/tests/{wav-call-vad.test.tsx,assistant-chat.test.cjs}. FSM, VAD, AEC del dispositivo, turnos semánticos, cancelación y pruebas con audio sintético. Mantener privacidad y confirmaciones del backend. AP411–416, AP424–425.

2026-12-28 · Windows · verificación local iniciada en 6620306 y terminada en fffb098 con actualizaciones concurrentes ajenas a voz. Implementación local de Codex y campaña inicial delegada a tester_voz. AP411–416 y AP424–425 PARTIAL. Con datos sintéticos, PASS en pnpm exec vitest run para ari-call, ari-live-capture, wav-call-vad y coverage-web-wav (31 pruebas). Cobertura V8 de ari-call.ts, ari-live-capture.ts y wavMicrophone.ts con 95.13% líneas, 91.52% funciones, 87% ramas y 92.19% sentencias. Sin agregación de UI. PASS en node --test apps/web/tests/assistant-chat.test.cjs con Edge y pista continua, interrupción y descarte de respuesta obsoleta. PASS en pnpm format:check y pnpm --dir apps/web build. PASS en pnpm verify con typecheck, lint, 8762 pruebas de Vitest aprobadas, 37 omitidas y 43/43 de Node y Edge. PASS en tsc estricto adicional de NluConversation.tsx y ari-call.ts con ES2024 tras fffb098. Sin CI remota, equipo físico ni medición acústica. La cancelación de eco depende del navegador. Ajustes en callDefaults y streamDefaults. Los parciales del STT en vivo guían la espera con reglas lingüísticas, y el modo WAV sin parciales usa silencio sostenido.

### W02-UX · ARI-LLAMADA · ciclo continuo

Codex, rama local feature/W02-UX-equipo, base 9220f30. Corrección solicitada T01–T18 sin publicación. Rutas permitidas para este ticket: TASKS.md, docs/operacion/ARI-LLAMADA.md, apps/web/src/{NluConversation,VisitVoiceTurn,NluVisitClarification,VoicePrivacyPanel}.tsx, apps/web/src/{ari-call,ari-live-capture,wavMicrophone,localVoiceFeedback,ari-reply}.ts, apps/web/tests/{assistant-chat.test.cjs,ari-call.test.ts,ari-reply.test.ts,fixtures/ari-call.cjs,wav-call-vad.test.tsx}, apps/backend/tests/nlu-text-turn.test.ts. Sin alterar autorización, contratos, dependencias ni servicios externos.

2026-12-28 · Windows · cbe107c con cambios ARI-LLAMADA. PASS pnpm verify (typecheck, lint, 8766 Vitest, 38 omitidas y 45/45 Node y Edge), pnpm format:check, compilación web y TypeScript estricto adicional. Codex implementó y verificó. El agente tester_voz ejecutó la campaña inicial que detectó la limpieza de un temporizador inexistente, corregida y comprobada en los 150 casos afectados. T01–T17 con pruebas controladas. T18 PASS en laboratorio local de voz con Vosk y AgendaNLU, 10 turnos por una pista en Edge. Validación acústica física, CI remota y despliegue NO EJECUTADOS. AP411–416, AP424–425 y cobertura integral PARTIAL. [Bitácora, alcance y comandos](docs/operacion/ARI-LLAMADA.md).

### W02-UX · ARI-REINTENTO · reconocimiento continuo

Corrección local por Codex en feature/W02-UX-equipo sobre 4fc31a7. Evitar avisos hablados repetidos, distinguir fallos de transporte de audio sin palabras y respetar el límite de paquetes del servidor. Rutas permitidas para la corrección en TASKS.md, docs/operacion/ARI-LLAMADA.md, apps/web/src/{NluConversation.tsx,ari-live-capture.ts,ari-reply.ts}, apps/web/tests/{assistant-chat.test.cjs,fixtures/ari-call.cjs,ari-live-capture.test.ts}. Sin cambios de backend, permisos, dependencias o publicación.

Extensión ARI-REINTENTO en apps/web/src/ari-call.ts y apps/web/tests/ari-call.test.ts. La prueba sintética de Vosk reconoció «consulta mis citas de mañana» con confianza mínima 0,37 en «mis». Contrastar las hipótesis para consultas personales acotadas sin tocar las confirmaciones.

2026-12-28 · Windows · 4fc31a7 y cambios ARI-REINTENTO. Codex, sin delegación adicional. AP411–416 y AP424–425 PARTIAL. El primer T10 de recuperación por WAV no observó un estado transitorio. Se registraron las transiciones con MutationObserver y se verificó también la vuelta al streaming. PASS en pnpm verify (8771 Vitest, 38 omitidas, 46/46 Node y Edge), pnpm format:check, TypeScript estricto ES2024 y pnpm --dir apps/web build. PASS T18 con diez saludos sintéticos. Ensayo y cobertura parcial en docs/operacion/ARI-LLAMADA.md. Equipo físico y CI remota NO EJECUTADOS.

### W02 · Integración local solicitada en develop

Codex integra las diferencias de feature/W02-UX-equipo (fe1103a), feature/ARI-20000-entrenamiento (220abc1) y codex/integracion-nlu (6fba799) respecto de sus bases comunes, incluidos los archivos de ambas fusiones. Resolución manual limitada a conflictos, TASKS.md, apps/web/src/ari-reply.ts y apps/web/tests/ari-reply.test.ts. Rama de preparación codex/integrar-ari-develop. Sin cambios remotos, ajustes de seguridad ni datos de usuario.

Compatibilidad comprobada en la primera verificación. Se incluyen apps/backend/tests/{ml-local-dispatch.test.ts,nlu-local-session.test.ts,nlu-voice-fixture.ts,voice-local-adapter.test.ts,nlu-voice-disposal.test.ts,nlu-query-context.test.ts} para el contrato vigente de ejecución en milisegundos, y apps/web/tests/coverage-web-wav.test.tsx para los dos lados del límite WAV. Se conserva el rechazo de audio excesivo sin truncarlo.

La comprobación de integridad de los datos de entrenamiento detectó conversión automática de LF a CRLF en Windows. Se incluye .gitattributes para preservar los bytes versionados de ml/artifacts/**/*.jsonl sin modificar los valores ni las huellas registradas. Se aplica el formato del repositorio a los cinco archivos importados que señaló Prettier.

2026-12-28 · Windows · integración de 2983098 con 6fba799. PASS en pnpm verify (typecheck, lint, 8832 Vitest y 49 omitidas, 50/50 de Node y Edge), pnpm format:check, pnpm --dir apps/web build, T18 aislado (Edge con pista sintética, Vosk y AgendaNLU) y python -m unittest discover -s packages/agenda_nlu/tests con el entorno local de NLU y UTF-8 (578 casos, 8 omitidos, sin fallos). AP411–416 y AP424–425 PARTIAL. Sin micrófono físico, CI remota, publicación ni cobertura global nueva. Integración local autorizada, sin rebase ni cambios en main.

### W02-UX · Interrupciones en llamada local (5180)

Codex · feature/W02-integracion-ari · alcance de diagnóstico y corrección en TASKS.md, apps/web/vite.config.ts, apps/web/src/{NluConversation.tsx,ari-live-capture.ts}, apps/web/tests/{assistant-chat.test.cjs,fixtures/ari-call.cjs,ari-live-capture.test.ts}, apps/backend/src/ml-coordinator.ts y apps/backend/tests/coverage-backend-runtime.test.ts. Reproducir 503 con voz sintética, liberar turnos interrumpidos y comprobar recuperación. Sin cambios de HTTPS, permisos, contratos públicos ni persistencia de audio.

2026-12-28 · Windows · base f4a6bde · AP411–416 y AP424–425 PARTIAL. Cambios finales solo en web, pruebas y esta ficha. La interrupción usa el mismo micrófono y un canal reautorizado, con cola PCM acotada y reintento únicamente de admisión antes de enviar audio. Se excluyen confirmaciones. Tras pérdida del canal se renueva el acceso para la frase siguiente. Reproducción inicial en Edge con audio sintético, Vosk, AgendaNLU y servidor local: 503 al interrumpir la interpretación. Después, PASS en interrupción, descarte de respuesta tardía, ruido sin respuesta hablada y recuperación tras revocación inducida. La frase coincidente con la revocación se pierde. PASS en pnpm verify (8838 Vitest, 49 omitidas, 51/51 Node y Edge), pnpm format:check y pnpm --dir apps/web build. Sin prueba física de micrófono ni CI remota para este ajuste.

### W02-UX · Inicio de llamada tras vencer el acceso web

Codex · feature/W02-integracion-ari · base 5340d09. Archivos permitidos: TASKS.md, apps/web/src/NluConversation.tsx y apps/web/tests/{assistant-chat.test.cjs,i02-coverage.test.tsx}. Verificar la sesión al iniciar la llamada usando la lectura autenticada existente. Cubrir recuperación, cancelación y denegación sin repetir configuraciones ni enviar audio antes de la validación. Sin cambios al sistema de autenticación ni a la duración de sesiones.

2026-12-28 · Windows · AP411–416 y AP424–425 PARTIAL. Edge local, pista sintética, Vosk y AgendaNLU: 401 inducido al pulsar el botón reprodujo la salida inmediata. Tras la corrección, la renovación de acceso devolvió 204, hubo una configuración 200, respuesta a «hola» y retorno a escucha. Un 503 inducido dejó visible el reintento y la segunda conexión respondió. PASS en pnpm verify (8843 Vitest, 49 omitidas, 51/51 Node y Edge), pnpm format:check y pnpm --dir apps/web build. Sin micrófono físico ni CI remota.

### W02 · Guía visual y promoción solicitada a main

Codex · feature/W02-guia-main desde origin/develop cacb189. Integración de los dos arreglos de voz locales 5340d09 y abff6cc, con árbol comprobado contra develop local. Alcance documental en TASKS.md, README.md, docs/guia/README.md y docs/guia/capturas/*.png. Capturas de la web con datos de ejemplo en Edge. Revisar, verificar e integrar mediante PR a develop y de develop a main. Sin despliegue, credenciales, cambios de permisos ni ejecución de AWS.
