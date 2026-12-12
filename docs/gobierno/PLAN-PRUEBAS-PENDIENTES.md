# Plan de pruebas pendientes

Los escenarios siguientes están NO EJECUTADOS y no acreditan seguridad ni cierre.

| ID | Funcionalidad | Escenario y resultado esperado | Prioridad | Estado |
|---|---|---|---|---|
| A07-W01-01 | Caché web | 200 seguido de 304 autorizado devuelve la representación en RAM; revocación o error no devuelve datos previos. | Alta | NO EJECUTADA |
| A07-W01-02 | Aislamiento | Cambio de sesión, actor, propietario, ruta o parámetros no reutiliza datos de otro ámbito; logout invalida respuestas tardías. | Alta | NO EJECUTADA |
| A07-W01-03 | Transporte | HTTPS y mismo origen obligatorios; rechazar redirección, cuerpo no JSON y falta de ETag; backend valida permisos en 200 y 304. | Alta | NO EJECUTADA |
| S01-S02-01 | Offline | Validar vencimiento, reloj manipulado, cifrado, purga y aislamiento tras reinicio o cierre de sesión en Android/iOS. | Alta | NO EJECUTADA |
| S01-S02-02 | Sincronización | Revalidar permisos, versión y conflictos; rechazar aprobación sin propietario/OTP, operaciones no admitidas y duplicados. | Alta | NO EJECUTADA |
| S01-S02-03 | Clientes móviles | Probar bloqueo en segundo plano, pérdida de red, errores nativos, accesibilidad y purga en dispositivos físicos. | Alta | NO EJECUTADA |
| A04-HTTP-01 | Identidad y sesiones | Contrastar contratos, fronteras móvil/web, cookies, CSRF, origen y respuestas de los routers combinados. | Alta | NO EJECUTADA |
| A04-HTTP-02 | Renovación | Rotación concurrente, reutilización, revocación y expiración absoluta bajo transacciones PostgreSQL. | Alta | NO EJECUTADA |
| A04-HTTP-03 | Recuperación | Emisión, reenvío, cuota, OTP, regeneración única y revocación bajo carreras. | Alta | NO EJECUTADA |
| A04-HTTP-04 | Aislamiento | Listado y revocación de sesiones propias con anti-IDOR, parámetros inválidos y autorización revocada. | Alta | NO EJECUTADA |
| A05-DB-01 | Citas TIMED | Aplicar migración en PostgreSQL ficticio y verificar constraints, rollback y pertenencia a agenda. | Alta | NO EJECUTADA |
| A05-HTTP-01 | Crear y consultar | Validar campos, zona, sesión, propietario, anti-IDOR, orígenes y CSRF; escrituras fallan cerradas sin protección RPO. | Alta | NO EJECUTADA |
| A05-CONC-01 | Cruces e idempotencia | Ejercer solicitudes concurrentes, confirmación obsoleta, versiones, reintento y auditoría atómica. | Alta | NO EJECUTADA |
| A05-INT-01 | Composición | Contrastar routers de identidad y agenda, errores de transporte, respuestas y regresión de registro/login. | Alta | NO EJECUTADA |
| A04-LOGIN-05 | Sexta sesión | Después de OTP válido listar solo sesiones propias sin emitir credenciales; selección ajena, revocación, expiración y carreras nunca superan cinco sesiones. | Alta | NO EJECUTADA |
| A04-LOGIN-06 | Desafío y cambios de credencial | Validar invalidación de desafíos y contextos durante cambio de contraseña/correo y concurrencia con LOGIN. | Alta | NO EJECUTADA |
| A05-MUT-01 | Edición y cancelación | Comprobar autorización, sesión, idempotencia, revisión obsoleta y contención ante RPO no verificable. | Alta | NO EJECUTADA |
| A05-MUT-02 | Concurrencia y auditoría | Verificar carreras crear/editar/cancelar, confirmaciones de cruces cambiantes y conservación atómica de revisiones. | Alta | NO EJECUTADA |
| A05-MUT-03 | Integración | Comprobar efectos de citas editadas o canceladas en asignaciones, solicitudes, avisos y restauración. | Alta | NO EJECUTADA |
| A04-CRED-01 | Cambio de credencial | Verificar reautenticación específica, invalidez de desafíos y todas las sesiones, rollback y aislamiento multiusuario. | Alta | NO EJECUTADA |
| A04-CRED-02 | Concurrencia | Detectar y gestionar interbloqueos entre cambio de credencial, LOGIN y rotación sin reabrir accesos. | Alta | NO EJECUTADA |
| A04-LOGIN-07 | Fábrica LOGIN | Verificar integración de inicio, reenvío, OTP y selección con proveedor, claves, cuotas y anti-enumeración. | Alta | NO EJECUTADA |
| A06-SOL-01 | Solicitudes | Verificar vínculo vigente, propietario, privacidad, revisión, idempotencia y vencimiento de siete días ante carreras de retiro, rechazo y revocación. | Alta | NO EJECUTADA |
| A06-SOL-02 | HTTP y persistencia | Contrastar transporte web/móvil, RPO, auditoría, rollback y migración en PostgreSQL ficticio. | Alta | NO EJECUTADA |
| A06-OTP-01 | APPROVAL | Probar generación HMAC, intentos, cuotas, reenvíos, vencimiento, aislamiento y carreras con cambios de revisión o revocación. | Alta | NO EJECUTADA |
| A06-OTP-02 | Aprobación atómica | Verificar comprobante de propósito exclusivo, entrega, consumo único, idempotencia y aplicación atómica una vez definido P46. | Alta | NO EJECUTADA |
| RPO-AUTH-01 | Protección durable | Verificar que ninguna ruta de escritura ordinaria se habilite sin evidencia válida y que llamadas antiguas no la eludan. | Alta | NO EJECUTADA |
| RPO-AUTH-02 | Carreras y frescura | Verificar serialización de revocación y escritores, vencimiento durante espera/commit, rollback y fallo de base de datos. | Alta | NO EJECUTADA |
| W01-UI-01 | Inicio y sesiones | Validar inicio, OTP, reenvío, selección, renovación, cierre, revalidación y aislamiento sin persistir secretos. | Alta | NO EJECUTADA |
| W01-UI-02 | Interfaz web | Verificar calendario, consulta autorizada, idiomas, errores, accesibilidad y navegadores con backend real. | Alta | NO EJECUTADA |
| W01-UI-03 | Build e i18n | Definir y fijar dependencias autorizadas, integrar i18next/react-i18next y comprobar compilación reproducible. | Alta | NO EJECUTADA |
| A06-INV-01 | Invitaciones | Verificar sesión, anti-enumeración, correo verificado, caducidad, uso único y aislamiento entre propietarios. | Alta | NO EJECUTADA |
| A06-INV-02 | Fallos y carreras | Comprobar admisión, proveedor, pérdida de entrega, RPO, idempotencia, rollback, revocación y reingreso. | Alta | NO EJECUTADA |
| A06-REV-01 | Revocación integral | Comprobar cancelación de solicitudes, devolución de diligencias, conservación histórica y revocación de accesos. | Alta | NO EJECUTADA |
| M01-APP-01 | Móvil y sesión | Validar login, OTP, selección, refresco single-flight y ausencia de tokens en almacenamiento inseguro. | Alta | NO EJECUTADA |
| M01-APP-02 | Ciclo de vida | Probar bloqueo inmediato, diálogo biométrico, retorno de suspensión y purga de SecureStore en Android/iOS físicos. | Alta | NO EJECUTADA |
| M02-APP-01 | Agenda móvil | Validar calendario civil, consulta autorizada, errores/red, idiomas y accesibilidad nativa con backend real. | Alta | NO EJECUTADA |
| A06-REV-02 | Revocación de vínculo | Verificar devolución de diligencias, cancelación de solicitudes, aislamiento, auditoría e idempotencia con múltiples responsables. | Alta | NO EJECUTADA |
| A06-REV-03 | Estados no resueltos | Verificar rollback y error ante citas pasadas, canceladas, eliminadas o realizadas; comprobar avisos al integrar su modelo. | Alta | NO EJECUTADA |
| W01-EDIT-01 | Formularios TIMED | Verificar creación, edición, cancelación, zona/offset, dirección, errores RPO y accesibilidad bilingüe. | Alta | NO EJECUTADA |
| W01-EDIT-02 | Reintentos | Verificar idempotencia ante respuesta perdida, cambios de cruces y recarga; definir reconciliación posterior sin persistir secretos. | Alta | NO EJECUTADA |
| A06-REM-01 | Recordatorios | Verificar deduplicación, privacidad, revisión, destinatario y consentimiento con datos ficticios. | Alta | NO EJECUTADA |
| A06-REM-02 | Revocación y outbox | Comprobar rollback y carreras revocación/encolado/despacho sin afectar a otros destinatarios ni reenviar avisos vencidos. | Alta | NO EJECUTADA |
| M02-EDIT-01 | Editor móvil | Verificar creación/edición/cancelación, revisión, zona, accesibilidad, confirmaciones y errores RPO en dispositivos. | Alta | NO EJECUTADA |
| M02-EDIT-02 | Operación incierta | Verificar idempotencia ante pérdida de respuesta y conciliación tras bloqueo/reinicio sin persistir secretos. | Alta | NO EJECUTADA |
| A06-REM-03 | Programación | Verificar extremos 1 minuto/365 días, unión y deduplicación de preferencias, límite 20/21 y confirmación. | Alta | NO EJECUTADA |
| A06-REM-04 | Seguridad | Validar sesión, propietario, vínculo, revisión, RPO, aislamiento, concurrencia, cancelación y rollback. | Alta | NO EJECUTADA |
| A05-LIST-01 | Listado de agenda | Validar owner, cursor ajeno, revocación, orden y paginación durante cambios concurrentes. | Alta | NO EJECUTADA |
| A05-LIST-02 | Clientes y fechas | Verificar zona/DST, citas multidiarias, recarga, errores, accesibilidad y consistencia de páginas web/móvil. | Alta | NO EJECUTADA |
| A06-REM-05 | Reserva de avisos | Verificar reservas concurrentes, límites, sesión/vínculo/revisión revocados, confirmación y RPO. | Alta | NO EJECUTADA |
| A06-REM-06 | Entrega | Verificar consentimiento, vencimiento, idempotencia y tratamiento de entrega incierta antes de habilitar cualquier proveedor. | Alta | NO EJECUTADA |
| ML-QUEUE-01 | Coordinación global | Verificar admisión concurrente, límites 20/5/1, aislamiento de cuentas y espera/ejecución independientes. | Alta | NO EJECUTADA |
| ML-QUEUE-02 | Cancelación y recuperación | Validar vencimiento, sesión/vínculo revocados, caída de procesos, parada incierta, fencing y liberación del cupo. | Alta | NO EJECUTADA |
| ML-QUEUE-03 | Equidad y despacho | Definir política aprobada, probar selección y orden antes de habilitar promoción y ejecución. | Alta | NO EJECUTADA |
| W02-COL-01 | Colaboración en clientes | Verificar invitación, aceptación, revocación y solicitudes con sesión vigente, aislamiento y confirmación explícita. | Alta | NO EJECUTADA |
| W02-COL-02 | Resultado incierto | Comprobar reintentos idempotentes, respuesta perdida, expiración de sesión y ausencia de persistencia de datos privados. | Alta | NO EJECUTADA |
| W02-COL-03 | Integración móvil | Verificar disponibilidad de identificadores aleatorios seguros, accesibilidad y manejo de tokens en dispositivos físicos. | Alta | NO EJECUTADA |
| A05-COMP-01 | Finalización manual | Comprobar propietario, anti-IDOR, CSRF, confirmación, revisión vigente e idempotencia. | Alta | NO EJECUTADA |
| A05-COMP-02 | Integridad y concurrencia | Comprobar carreras con responsables y solicitudes, aviso pendiente, control RPO y rollback transaccional. | Alta | NO EJECUTADA |
| A04-SESS-UI-01 | Gestión de sesiones | Verificar revocación, refresco concurrente, respuesta incierta, expiración, accesibilidad y dispositivos físicos. | Alta | NO EJECUTADA |
| A06-LIST-01 | Consultas de colaboración | Comprobar aislamiento multiowner, anti-IDOR, sesión y revocación o privatización durante la lectura. | Alta | NO EJECUTADA |
| A06-LIST-02 | Solicitudes y paginación | Verificar vencimiento, detalle privado, cursores, orden y ausencia de 304 sin autorización vigente. | Alta | NO EJECUTADA |
| A05-COMP-UI-01 | Finalización en clientes | Verificar confirmación, revisión, reintento idempotente, responsables, solicitudes pendientes y error RPO. | Alta | NO EJECUTADA |
| A06-LIST-UI-01 | Listados de colaboración | Verificar paginación, revocación entre lectura y acción, caducidad, aislamiento, red y accesibilidad. | Alta | NO EJECUTADA |
| A05-DEL-01 | Eliminación y restauración | Comprobar propietario, anti-IDOR, CSRF, revisión, idempotencia, rollback y protección RPO. | Alta | NO EJECUTADA |
| A05-DEL-02 | Recuperación e historial | Verificar ventana de 90 días, reloj, privacidad, conflictos, estados terminales y ausencia de reactivación de responsables o avisos. | Alta | NO EJECUTADA |
| A05-DEL-03 | Concurrencia | Comprobar carreras con purga, solicitudes, cancelación y despacho de avisos. | Alta | NO EJECUTADA |
| A05-DEL-LIST-01 | Citas recuperables | Comprobar aislamiento de propietarios/asistentes, caducidad, cursores y carreras con restauración, edición y purga. | Alta | NO EJECUTADA |
| A05-DEL-UI-01 | Papelera web y móvil | Verificar confirmación, paginación, privacidad, revocación, plazo, errores RPO y accesibilidad. | Alta | NO EJECUTADA |
| A05-DEL-UI-02 | Resultado incierto | Comprobar reintentos idempotentes y conciliación después de bloqueo o reinicio, sin persistir datos privados. | Alta | NO EJECUTADA |
| A04-REG-UI-01 | Registro y verificación | Comprobar solicitud genérica, reenvío, consumo único, claves no coincidentes, expiración y respuesta incierta sin revelar cuentas. | Alta | NO EJECUTADA |
| A04-REG-HTTP-01 | Seguridad del registro | Comprobar origen, CSRF, preflight, límites JSON y separación web/móvil para las tres rutas de registro. | Alta | NO EJECUTADA |
| S01-GATE-01 | Bloqueo offline | Comprobar expulsión por segundo plano, vencimiento, tiempo no confiable, purga fallida y carreras de lecturas en dispositivos físicos. | Alta | NO EJECUTADA |
| S01-KEY-01 | Custodia de clave | Comprobar autenticación nativa, revocación, restauración de respaldo, pérdida de clave y purga durable de todos los archivos. | Alta | NO EJECUTADA |
| A06-ASG-01 | Asignación de responsables | Comprobar propietario, anti-IDOR, destinatario verificado, cita compartida y vínculo vigente o revocado. | Alta | NO EJECUTADA |
| A06-ASG-02 | Revisión e integridad | Verificar idempotencia, concurrencia, acuses pendientes por revisión, avisos cancelados, rollback y protección RPO. | Alta | NO EJECUTADA |
| M01-REG-01 | Registro móvil | Verificar solicitud genérica, caducidad de OTP, interrupción de red y limpieza de credenciales en segundo plano. | Alta | NO EJECUTADA |
| I02-APP-01 | Composición del backend | Comprobar que registro, LOGIN, recuperación, sesiones y agenda comparten Prisma/reloj y protegen cada canal. | Alta | NO EJECUTADA |
| I02-APP-02 | Dependencias externas | Verificar rechazo seguro si faltan proveedor, admisión, corpus o evidencia RPO, sin emisión de credenciales ni escrituras no autorizadas. | Alta | NO EJECUTADA |
| A06-ACK-01 | Consulta y acuse | Comprobar aislamiento de propietario/asistente, paginación, acuse propio repetido y rechazo de revisión anterior. | Alta | NO EJECUTADA |
| A06-ACK-02 | Concurrencia del acuse | Verificar revocación/reingreso, edición semántica, estados terminales, rollback y bloqueo RPO. | Alta | NO EJECUTADA |
| I02-MAIL-01 | Correo de identidad | Comprobar destinatario validado, código/caducidad, ámbitos de idempotencia y aceptación sin afirmar entrega. | Alta | NO EJECUTADA |
| I02-MAIL-02 | Fallos de proveedor | Comprobar timeout, rechazos, secretos ausentes y ausencia de datos sensibles en logs o respuestas; no duplicar envíos. | Alta | NO EJECUTADA |
| A04-PW-RANGE-01 | Archivo local de contraseñas | Verificar manifiesto aprobado, rango faltante o alterado, lectura concurrente, tamaño y rechazo sin acceso a red. | Alta | NO EJECUTADA |
| A06-SHARED-01 | Agenda compartida | Comprobar aislamiento por propietario, anti-IDOR, cita privada, vínculo revocado y sesión vencida en listado y detalle. | Alta | NO EJECUTADA |
| A06-SHARED-02 | Concurrencia y paginación | Verificar privatización/revocación durante lectura, cursores, ausencia de 304 sin autorización y que no se mezclen ámbitos. | Alta | NO EJECUTADA |
| A06-COM-01 | Comentarios de cita | Verificar autor, aislamiento multiowner, privacidad, vínculo vigente, revisión e idempotencia de alta, edición y borrado. | Alta | NO EJECUTADA |
| A06-COM-02 | Audiencia e integridad | Comprobar revocación, reingreso, privatización/recompartición, historial, rollback, RPO y ausencia de cambios en acuses. | Alta | NO EJECUTADA |
| A06-UI-01 | Asignación y agendas compartidas | Verificar cambio de propietario, respuestas tardías, paginación, revocación, acuse propio y accesibilidad. | Alta | NO EJECUTADA |
| A06-DONE-01 | Realización individual | Verificar actor, acuse/revisión, confirmación, vínculo y repetición idempotente sin cerrar otras asignaciones. | Alta | NO EJECUTADA |
| A06-DONE-02 | Cierre colectivo | Comprobar responsables concurrentes, solicitudes pendientes, revisión antigua, cancelación de avisos, rollback y RPO. | Alta | NO EJECUTADA |
| A06-REMOVE-01 | Retiro de responsables | Verificar propietario, último responsable, revisión/idempotencia, estados terminales y ausencia de cierre o autoasignación. | Alta | NO EJECUTADA |
| A06-REMOVE-02 | Avisos y concurrencia | Comprobar cancelación del retirado, conservación de otros, entregas inciertas, rollback y RPO. | Alta | NO EJECUTADA |
| I02-OPTIONS-01 | Preflight HTTP | Verificar OPTIONS GET/POST de comentarios y solicitudes con origen/CSRF permitidos y rechazados. | Alta | NO EJECUTADA |
| A06-COM-UI-01 | Comentarios en clientes | Verificar autoría, texto sin HTML, alcance, confirmación, revocación, versiones y resultado incierto. | Alta | NO EJECUTADA |
| A06-DONE-UI-01 | Realización en clientes | Comprobar acuse previo, confirmación, resultado individual o global, 503, reintentos y accesibilidad. | Alta | NO EJECUTADA |
| A05-PRIVATE-01 | Privatización | Verificar propietario, confirmación/preview obsoleta, revisión, IDOR y revocación de accesos. | Alta | NO EJECUTADA |
| A05-PRIVATE-02 | Efectos y concurrencia | Comprobar responsables, solicitudes, avisos inciertos, época de comentarios, rollback, idempotencia y RPO. | Alta | NO EJECUTADA |
| A06-REM-HTTP-01 | API de recordatorios | Verificar lectura aislada del propietario, cursores, sesión, CSRF y control de revisión al crear y cancelar. | Alta | NO EJECUTADA |
| A06-REM-HTTP-02 | Efectos y entrega | Comprobar límite de preferencias, reintentos, revocación y RPO; confirmar que registrar no afirma entrega. | Alta | NO EJECUTADA |
| A05-CIVIL-01 | Citas sin hora y todo el día | Comprobar fechas civiles, fin exclusivo, datos requeridos, propietario e idempotencia sin convertir a instantes. | Alta | NO EJECUTADA |
| A05-CIVIL-02 | Consulta civil | Verificar rangos, cursor, aislamiento, solapamientos multidiarios, RPO y migración sobre datos ficticios. | Alta | NO EJECUTADA |
| A06-PREF-01 | Preferencias generales | Verificar límites, deduplicación, aislamiento de usuario, sesión y rechazo seguro sin protección RPO. | Alta | NO EJECUTADA |
| A06-PREF-02 | Cambio concurrente | Comprobar creación simultánea, aviso pendiente o entrega incierta, idempotencia y rollback. | Alta | NO EJECUTADA |
| ML-HTTP-01 | Coordinación NLU | Verificar autorización de cuenta/ámbito, estados y cancelación sin liberar la plaza de un trabajo aún activo. | Alta | NO EJECUTADA |
| ML-HTTP-02 | Integración de ejecución | Comprobar admisión y procesamiento reales antes de exponer el router; sin despachar modelos ni aceptar contenido hasta integración. | Alta | NO EJECUTADA |
| A05-CIVIL-03 | Rangos civiles | Verificar calendario gregoriano, años bisiestos, límites inclusivos/exclusivos, intervalos de varios días y paginación. | Alta | NO EJECUTADA |
| W02-M02-REM-01 | Recordatorios en clientes | Verificar configuración, destinatario, límites, conflicto de revisión y aviso explícito de entrega deshabilitada. | Alta | NO EJECUTADA |
| W02-M02-PRIV-01 | Privatización en clientes | Verificar impacto previo, confirmación, conflictos, reintento idempotente, aislamiento y accesibilidad. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-01 | Citas civiles en clientes | Verificar fechas sin hora, fin exclusivo, paginación, reintento e interacción móvil accesible. | Alta | NO EJECUTADA |
| A05-SHARE-01 | Compartir cita | Verificar propietario, confirmación, revisión, idempotencia y rechazo de citas pasadas o terminales. | Alta | NO EJECUTADA |
| A05-SHARE-02 | Privacidad histórica | Comprobar audiencia de comentarios, ausencia de reactivación de responsables/avisos, solicitudes pendientes, concurrencia y RPO. | Alta | NO EJECUTADA |
| W01-M02-SHARE-01 | Compartir en clientes | Comprobar confirmación, versión, reintento, revocación, errores RPO y ausencia de reactivación de avisos. | Alta | NO EJECUTADA |
| A06-INBOX-01 | Avisos internos | Verificar inserción transaccional, deduplicación, aislamiento de destinatario y proyección neutra. | Alta | NO EJECUTADA |
| A06-INBOX-02 | Reintentos y privacidad | Comprobar rollback, sesión revocada, cursor ajeno, ausencia de entrega push ficticia y acceso a detalle. | Alta | NO EJECUTADA |
| A06-INBOX-03 | Apertura autorizada | Verificar aviso ajeno, vínculo revocado, cita privada y sesión vencida antes de devolver detalle. | Alta | NO EJECUTADA |
| A05-LIST-03 | Estado de realización | Verificar que lista y detalle muestran la misma revisión de realización sin confundirla con cancelación. | Alta | NO EJECUTADA |
| W01-M02-INBOX-01 | Avisos en clientes | Verificar paginación, apertura autorizada, acceso perdido, sesión y ausencia de marcado de lectura ficticio. | Alta | NO EJECUTADA |
| W01-M02-PREF-01 | Preferencias en clientes | Verificar límites, 409 con avisos pendientes, resultado incierto, accesibilidad y que no se promete envío. | Alta | NO EJECUTADA |
| A04-REC-UI-01 | Códigos de recuperación | Verificar emisión inicial única, sesión, presentación segura, cierre y limpieza en segundo plano. | Alta | NO EJECUTADA |
| A04-REC-UI-02 | Resultado incierto | Comprobar pérdida de respuesta, consulta de estado, 409 y ausencia de códigos ficticios o persistidos en clientes. | Alta | NO EJECUTADA |
| A05-CAT-01 | Categorías propias | Verificar aislamiento, unicidad, 0/10/11 categorías, validación, idempotencia y RPO. | Alta | NO EJECUTADA |
| A05-CAT-02 | Historia y concurrencia | Comprobar conjuntos vacíos, revisión anterior, retiros, responsables/avisos pendientes y rollback. | Alta | NO EJECUTADA |
| A05-SEARCH-01 | Búsqueda propia | Verificar aislamiento, filtros por tipo/categoría, cursores ajenos, coincidencia literal y sesión revocada. | Alta | NO EJECUTADA |
| A05-SEARCH-02 | Paginación y cambios | Comprobar cambios concurrentes, categorías retiradas, citas borradas/canceladas y resultados por fechas civiles. | Alta | NO EJECUTADA |
| W01-M02-CAT-01 | Categorías en clientes | Verificar catálogo, 0/10/11, revisión, errores, reintento incierto y aislamiento. | Alta | NO EJECUTADA |
| W01-M02-SEARCH-01 | Búsqueda en clientes | Verificar filtros, paginación, coincidencia literal, fechas civiles y datos privados. | Alta | NO EJECUTADA |
| W01-M02-REC-03 | Regeneración de códigos | Verificar contraseña, OTP de propósito específico, reemplazo, limpieza en segundo plano y resultado incierto. | Alta | NO EJECUTADA |
| A04-ADM-01 | Admisión durable | Verificar límites configurados por identidad/IP/global, HMAC y ausencia de secretos o identificadores claros. | Alta | NO EJECUTADA |
| A04-ADM-02 | Concurrencia y recuperación | Comprobar reenvíos idempotentes, reloj, rotación de claves/política, retención y fallo cerrado. | Alta | NO EJECUTADA |
| W01-M02-CAL-CIVIL-01 | Calendario civil | Verificar paginación, días multidiarios, cambio de mes, limpieza de sesión y ausencia de horas inventadas. | Alta | NO EJECUTADA |
| S01-CIPHER-01 | Candidato cifrado | Verificar en dispositivos soporte nativo de SQLCipher, clave, aislamiento por ámbito y rechazo sin cifrado. | Alta | NO EJECUTADA |
| S01-CIPHER-02 | Ciclo offline | Comprobar segundo plano, reloj confiable, purga durable, WAL/copias y ausencia de datos sin cifrar antes de habilitar. | Alta | NO EJECUTADA |
| A04-REC-UI-04 | Reenvío de reautenticación | Verificar límite de 120 segundos, requestId idempotente, respuestas inciertas y limpieza de secretos. | Alta | NO EJECUTADA |
| M01-EXPO-01 | Configuración móvil | Verificar SDK y dependencias compatibles, permisos biométricos, origen HTTPS y compilación nativa en Android/iOS. | Alta | NO EJECUTADA |
| S01-EXPO-01 | SQLCipher nativo | Comprobar que la app detecta cipher_version y falla cerrada en Expo Go o binario sin SQLCipher. | Alta | NO EJECUTADA |
| W01-DEV-01 | Servidor web | Verificar arranque reproducible, respuesta 503 sin backend y proxy HTTPS con origen/certificado autorizados. | Alta | NO EJECUTADA |
| I02-DEPS-01 | Dependencias de clientes | Revisar avisos de dependencias pares y compatibilidad real de Expo/React/Vite antes de compilar o distribuir. | Alta | NO EJECUTADA |
| I02-SERVER-01 | Arranque HTTPS local | Verificar configuración obligatoria, certificados, bind loopback, cliente Prisma y cierre ordenado sin ejecutar migraciones automáticas. | Alta | NO EJECUTADA |
| I02-SERVER-02 | Seguridad de identidad | Revisar admisión de registro, límites configurados, corpus aprobado, proveedor, claves independientes y ausencia de secretos en logs. | Alta | NO EJECUTADA |
| A04-ADM-REG-01 | Admisión de registro | Verificar límites configurados por identidad/IP/global, 202 neutral, verificación y conteo de intentos. | Alta | NO EJECUTADA |
| A04-ADM-REG-02 | Fallos y proxy | Comprobar fallo cerrado, ausencia de datos claros, concurrencia, reloj y tratamiento de IP detrás de proxy confiable. | Alta | NO EJECUTADA |
| A05-AVAIL-01 | Disponibilidad privada | Verificar vínculo, propietario, ausencia de IDs/metadatos y recorte de intervalos [inicio, fin). | Alta | NO EJECUTADA |
| A05-AVAIL-02 | Cobertura y revocación | Comprobar fechas civiles/sin fin, más de 100 intervalos, concurrencia de revocación, sesión y falta de caché. | Alta | NO EJECUTADA |
| W01-M02-AVAIL-01 | Disponibilidad en clientes | Verificar intervalo explícito, cambios de propietario, revocación, cobertura incompleta y ausencia de detalles privados. | Alta | NO EJECUTADA |
| A05-CAT-MUT-01 | Editar y retirar categorías | Verificar propiedad, confirmación, versión, unicidad, idempotencia y RPO. | Alta | NO EJECUTADA |
| A05-CAT-MUT-02 | Historia de categorías | Comprobar rechazo de referencias existentes, snapshots, concurrencia y futura política para referencias históricas. | Alta | NO EJECUTADA |
| W01-M02-CAT-MUT-01 | Gestionar categorías | Verificar edición/retiro, confirmación, revisión, referencias históricas y reintentos inciertos en ambos clientes. | Alta | NO EJECUTADA |
| A06-INV-ADM-01 | Admisión de invitaciones | Verificar cuotas configuradas por propietario/destinatario/global, anonimización y fallo cerrado. | Alta | NO EJECUTADA |
| A06-INV-ADM-02 | Emisión y concurrencia | Comprobar sesión/revocación entre admisión y transacción, cuotas consumidas, idempotencia pendiente, RPO y respuesta neutral. | Alta | NO EJECUTADA |
| A07-ETAG-01 | Revalidación de cita | Verificar 200/304 solo tras autorización vigente, ETag de representación exacta, no-store y CORS. | Alta | NO EJECUTADA |
| A07-ETAG-02 | Revocación y concurrencia | Comprobar expiración de sesión, revocación, edición concurrente y ausencia de 304 para errores. | Alta | NO EJECUTADA |
| A07-WEB-01 | Caché privada web | Verificar RAM, 200/304, revalidación de sesión, ausencia de ETag y purga ante errores o cambio de ámbito. | Alta | NO EJECUTADA |
| A07-WEB-02 | Ciclo de vida | Comprobar logout, cierre de sesión remoto, segundo plano, respuestas tardías y ausencia de persistencia privada. | Alta | NO EJECUTADA |
| A05-SEARCH-03 | Búsqueda tolerante | Verificar normalización de acentos, distancia elegida, aislamiento, páginas vacías con cursor y categoría ajena. | Alta | NO EJECUTADA |
| A05-SEARCH-04 | Carga de búsqueda | Evaluar coste y memoria de cadenas largas, consultas adversariales y concurrencia antes de habilitar en producción. | Alta | NO EJECUTADA |
| W01-M02-CAL-02 | Vistas de calendario | Verificar día/semana/mes, solapamiento de intervalos, fechas civiles, paginación y errores parciales. | Alta | NO EJECUTADA |
| W01-M02-SEARCH-FUZZY-01 | Búsqueda tolerante | Verificar selector explícito, filtros, paginación con página vacía, pérdida de sesión y carga. | Alta | NO EJECUTADA |
| ML04-MODEL-01 | Arquitecturas candidatas | Verificar formas, máscaras, padding, inicialización desde cero y ausencia de pesos externos. | Alta | NO EJECUTADA |
| ML04-MODEL-02 | Reproducibilidad y recursos | Evaluar semillas, compatibilidad PyTorch/ARM64, exportación, memoria y calidad solo con corpus aprobado. | Alta | NO EJECUTADA |
| W01-M02-REM-02 | Intervalos personalizados | Verificar unidades, conversión exacta, límites, duplicados y elección explícita sin valores predeterminados. | Alta | NO EJECUTADA |
| ML04-TOKEN-01 | Tokenizadores candidatos | Verificar vocabulario entrenado solo con train, offsets Unicode, acentos, desconocidos y ausencia de truncado. | Alta | NO EJECUTADA |
| ML04-TOKEN-02 | Alineación de entidades | Evaluar caracteres compuestos, grafemas, puntuación y BIO antes de utilizar corpus aprobado. | Alta | NO EJECUTADA |
| ML04-TRAIN-01 | Componentes de entrenamiento | Verificar padding, máscaras, etiquetas y pérdidas sin incluir tokens vacíos ni datos fuera de train. | Alta | NO EJECUTADA |
| ML04-TRAIN-02 | Reproducibilidad | Verificar semillas, pesos configurados, procedencia aprobada, límites de lote y ausencia de descarga de pesos. | Alta | NO EJECUTADA |
| S02-SYNC-01 | Cola offline candidata | Verificar autorización, revisión, requestKey, persistencia cifrada y estados inciertos sin reintentos automáticos. | Alta | NO EJECUTADA |
| S02-SYNC-02 | Ciclo y conflictos | Comprobar desconexión, segundo plano, revocación, purga durable y decisión humana antes de habilitar. | Alta | NO EJECUTADA |
| ML04-BIO-01 | Alineación BIO | Verificar offsets Unicode, límites exactos, acentos, espacios, solapamientos y rechazo de entidades no representables. | Alta | NO EJECUTADA |
| S02-SYNC-03 | Crear y editar offline | Verificar payload cifrado, revisión, sesión, propietario, cruces, solicitud idempotente y resultado incierto. | Alta | NO EJECUTADA |
| S02-SYNC-04 | Resolución manual | Comprobar conflictos y elección humana, sin aplicar cambios de asistente o aprobaciones sensibles automáticamente. | Alta | NO EJECUTADA |
| ML04-BIO-02 | Decodificación BIO | Verificar IDs desconocidos, secuencias I inválidas, límites Unicode, subpalabras y preservación de espacios. | Alta | NO EJECUTADA |
| S02-SYNC-05 | Acuse y realización offline | Comprobar vínculo, revisión, sesión, identificación del responsable y resultado incierto sin reintento automático. | Alta | NO EJECUTADA |
| S01-PURGE-01 | Purga reanudable | Verificar marcador durable, reinicios, cierre del almacén, borrado de clave y ausencia confirmada de base, WAL y respaldos. | Alta | NO EJECUTADA |
| ML03-BASE-01 | Baselines clásicos | Verificar TF-IDF ajustado solo con train, CRF BIO, parámetros explícitos y ausencia de pesos preentrenados. | Alta | NO EJECUTADA |
| ML03-BASE-02 | Reproducibilidad | Evaluar dependencias, licencias, semillas, separación de corpus y métricas solo tras aprobación humana. | Alta | NO EJECUTADA |
| S02-SYNC-06 | Comentarios offline candidatos | Verificar cifrado, autoría, vínculo, revisión, idempotencia, conflictos y resultado incierto. | Alta | NO EJECUTADA |
| A05-CAT-CREATE-01 | Categorías al crear | Verificar 0/10/11, pertenencia y estado activo, idempotencia, confirmación de cruce y rollback. | Alta | NO EJECUTADA |
| W01-M02-CAT-CREATE-01 | Categorías al crear | Verificar selección 0–10, paginación, categoría retirada, cruce y reintento del mismo payload. | Alta | NO EJECUTADA |
| A06-APPROVE-PATCH-01 | Preparación de cambios | Verificar proyección de campos y rechazo de patch vacío o campos ajenos, sin autorizar ni aplicar. | Alta | NO EJECUTADA |
| S02-SYNC-07 | Solicitudes delegadas offline | Verificar vínculo, propietario, versión, payload cifrado, idempotencia y que enviar solicitud no modifica la cita. | Alta | NO EJECUTADA |
| ML04-STEP-01 | Paso de entrenamiento | Verificar pérdida, clipping, gradientes no finitos, optimizador y ausencia de efectos al importar. | Alta | NO EJECUTADA |
| ML04-STEP-02 | Datos autorizados | Comprobar procedencia humana aprobada y separación de datos antes de ejecutar entrenamiento manual. | Alta | NO EJECUTADA |
| S02-CONFLICT-01 | Resolución manual | Verificar revalidación, confirmación, nueva clave y revisión, conservación de trazabilidad y no envío automático. | Alta | NO EJECUTADA |
| S02-CONFLICT-02 | Atomicidad y privacidad | Comprobar reemplazo cifrado, resultados inciertos no descartables, suspensión, revocación y rollback. | Alta | NO EJECUTADA |
| ML02-SPLIT-01 | Partición por grupos | Verificar familias, hablantes y duplicados conectados sin fuga entre train, validación, test y holdout. | Alta | NO EJECUTADA |
| ML02-SPLIT-02 | Holdout congelado | Verificar preservación de IDs, conflictos de grupos, hash externo y reproducibilidad sin procesar datos reales. | Alta | NO EJECUTADA |
| ML04-BPE-01 | Subpalabras candidatas | Verificar ajuste solo con train, fusiones reproducibles, desconocidos, acentos y offsets Unicode. | Alta | NO EJECUTADA |
| ML04-BPE-02 | Integridad y límites | Verificar vocabulario congelado, hash, grafemas, etiquetas BIO y ausencia de truncado o pesos externos. | Alta | NO EJECUTADA |
| S01-CLOCK-01 | Reloj monotónico candidato | Verificar Android/iOS, suspensión, reinicio, continuidad y rechazo cuando no existe fuente nativa confiable. | Alta | NO EJECUTADA |
| S01-CLOCK-02 | Lease y seguridad | Verificar ancla solo tras autorización exacta, ausencia de renovación por desbloqueo y límites ante dispositivo comprometido. | Alta | NO EJECUTADA |
| S01-CLOCK-03 | Continuidad Android | Verificar BOOT_COUNT, almacenamiento protegido, cambios de ámbito, reinicio y rechazo sin extender lease. | Alta | NO EJECUTADA |
| S01-CLOCK-04 | Copias y revocación | Comprobar exclusión de backup, rollback, serialización entre procesos y eliminación del ancla al purgar. | Alta | NO EJECUTADA |
| S01-LEDGER-01 | Registro de purgas | Verificar persistencia, corrupción, registro de handles, reinicio y rechazo sin evidencia durable. | Alta | NO EJECUTADA |
| S01-LEDGER-02 | Copias móviles | Verificar backup Android, transferencias por fabricante, copias anteriores y exclusión iOS antes de habilitar offline. | Alta | NO EJECUTADA |
| A06-PUSH-01 | Transporte Expo | Verificar payload neutro, token protegido, ticket, receipt, DeviceNotRegistered y ausencia de secretos en logs. | Alta | NO EJECUTADA |
| A06-PUSH-02 | Integración segura | Comprobar consentimiento, destinatario, revisión, outbox, entrega incierta y no reenvío de avisos vencidos antes de conectar worker. | Alta | NO EJECUTADA |
| A06-PUSH-REG-01 | Dispositivos push | Verificar consentimiento, cifrado, aislamiento, idempotencia y revocación al cerrar sesión. | Alta | NO EJECUTADA |
| A06-PUSH-REG-02 | Push opcional | Comprobar arranque móvil sin claves push, claves incompletas, permiso denegado y buzón interno disponible. | Alta | NO EJECUTADA |
| M02-PUSH-01 | Consentimiento móvil | Verificar permiso explícito, cambios en ajustes, resultado incierto, revocación y ausencia de token en logs. | Alta | NO EJECUTADA |
| I02-SCHEMA-01 | Esquema y migraciones | Comparar modelos Prisma con tablas SQL nuevas y comprobar que el siguiente cambio no proponga eliminar datos. | Alta | NO EJECUTADA |
| I02-SCHEMA-02 | Modelos Prisma nuevos | Revisar relaciones, claves, índices parciales, checks y triggers frente a migraciones 019–025 antes de generar cambios. | Alta | NO EJECUTADA |
| A05-RANGE-SEARCH-01 | Búsqueda por rango | Verificar intervalo TIMED con/sin fin y solapamientos, inicio inclusivo, fin exclusivo y cursor dentro del filtro. | Alta | NO EJECUTADA |
| A05-RANGE-SEARCH-02 | Fechas civiles | Verificar DATE_ONLY y ALL_DAY, fechas inválidas, fin exclusivo, sesión y aislamiento de propietario. | Alta | NO EJECUTADA |
| W01-M02-RANGE-01 | Clientes por rango | Verificar entrada de zona explícita, paginación, errores y ausencia de horas inventadas para fechas civiles. | Alta | NO EJECUTADA |
| A05-SEARCH-ASSIGNEE-01 | Búsqueda por responsable | Verificar asignación vigente, vínculo/revisión, propietario, cursor y exclusión de otras agendas. | Alta | NO EJECUTADA |
| W01-M02-ASSIGNEE-01 | Filtro de responsable | Verificar campos de búsqueda literal, cambios de filtros, paginación y sesión revocada. | Alta | NO EJECUTADA |

| A05-SEARCH-CAT-TEXT-01 | Búsqueda por nombre de categoría | Verificar coincidencia literal y tolerante, nombres retirados asociados, filtros combinados, paginación y aislamiento por propietario. | Alta | NO EJECUTADA |

| A05-SEARCH-FUZZY-ASSIGNEE-01 | Búsqueda tolerante por responsable | Verificar coincidencia tolerante con responsable vigente, vínculo revocado o retirado, categoría combinada, cursor y aislamiento. | Alta | NO EJECUTADA |
| A05-CIVIL-SESSION-01 | Lectura de citas civiles | Comprobar revocación concurrente antes de devolver detalle o rango y rechazo de sesiones distintas. | Alta | NO EJECUTADA |

| A05-REC-CIVIL-01 | Expansión civil de recurrencias | Verificar día nominal 29–31, años bisiestos, fechas límite inclusivas y conteo desde la ocurrencia inicial. | Alta | NO EJECUTADA |
| A05-REC-CIVIL-02 | Paginación de recurrencias | Verificar ventanas exclusivas, páginas vacías con continuación, límites de exploración y fechas máximas. | Alta | NO EJECUTADA |

| A05-REC-PREVIEW-01 | Vista previa de recurrencia | Verificar autenticación, límite de cálculo, reglas inválidas, paginación y que no se escriban citas ni series. | Alta | NO EJECUTADA |
| W01-REC-PREVIEW-01 | Vista previa web | Verificar frecuencias, fin inclusivo, conteo, cambio de campos, paginación y sesión revocada. | Alta | NO EJECUTADA |

| M02-REC-PREVIEW-01 | Vista previa móvil de recurrencia | Verificar fechas civiles, frecuencias, fin inclusivo, conteo, paginación, sesión revocada y accesibilidad. | Alta | NO EJECUTADA |

| A06-REM-MINE-01 | Recordatorios propios | Verificar aislamiento propietario/destinatario, revisión vigente, citas canceladas o eliminadas, cursores y sesión revocada. | Alta | NO EJECUTADA |
| W01-M02-REM-MINE-01 | Buzón de recordatorios | Verificar paginación, errores, horario local y aviso de envío deshabilitado en web y móvil. | Alta | NO EJECUTADA |

| A06-REM-RECEIVED-01 | Recordatorios asignados | Comprobar aislamiento, vínculo vigente/revocado, revisión del vínculo, asignación retirada o completada, privatización y cursores ajenos. | Alta | NO EJECUTADA |
| W01-M02-REM-RECEIVED-01 | Consulta de recordatorios asignados | Verificar selección de propietario, paginación, errores, cambio de vínculo y ausencia de promesa de envío. | Alta | NO EJECUTADA |

| A05-REVISION-READ-01 | Revisiones de cita | Comprobar propiedad, sesión revocada, citas eliminadas, paginación por versión y snapshots preservados. | Alta | NO EJECUTADA |
| W01-M02-REVISION-READ-01 | Revisiones en clientes | Verificar consulta, paginación, campos históricos, errores y que la interfaz no afirme auditoría completa. | Alta | NO EJECUTADA |

| A05-EVENT-READ-01 | Eventos registrados de cita | Comprobar propiedad, privacidad, sesión revocada, cursor ajeno, orden estable y eventos sin revisión como finalización. | Alta | NO EJECUTADA |
| W01-M02-EVENT-READ-01 | Eventos en clientes | Verificar paginación, errores, idioma y visualización separada de revisiones. | Alta | NO EJECUTADA |

| ML-DATA-AGREEMENT-01 | Acuerdo entre revisiones | Comprobar IDs, revisores distintos, intenciones, kappa indefinido, spans exactos, casos vacíos y desacuerdo de límites. | Alta | NO EJECUTADA |

| ML-DATA-CONSENSUS-01 | Registro de consenso | Comprobar texto y guía versionados, discrepancias, dos ratificadores, fechas, spans, huella y rechazo de registros incompletos. | Alta | NO EJECUTADA |
| ML-DATA-CONSENSUS-02 | Autenticidad de revisiones | Comprobar evidencia humana independiente, ratificaciones auténticas y exclusión de registros no verificados antes de entrenar. | Alta | NO EJECUTADA |

| ML-DATA-PIPELINE-01 | Preparación de dataset candidato | Comprobar texto y hash, consenso, rechazo del verificador, aislamiento por grupos y holdout congelado. | Alta | NO EJECUTADA |
| ML-DATA-PIPELINE-02 | Procedencia humana | Comprobar que solo un verificador confiable acepte evidencias auténticas y que el candidato no inicie entrenamiento ni promoción. | Alta | NO EJECUTADA |

| ML-FEATURES-01 | Características candidatas NLU | Comprobar vocabulario exclusivo de train, particiones y grupos intactos, etiquetas BIO y rechazo de textos largos o desalineados. | Alta | NO EJECUTADA |
| ML-FEATURES-02 | Protección de evaluación | Comprobar tokens desconocidos en evaluación, holdout sin congelar y ausencia de entrenamiento o selección de umbrales. | Alta | NO EJECUTADA |

| A05-HIST-CORRECT-01 | Corrección de cita realizada | Comprobar propiedad, confirmación, justificación, versiones, RPO, idempotencia y conflicto de correcciones concurrentes. | Alta | NO EJECUTADA |
| A05-HIST-CORRECT-02 | Preservación histórica | Comprobar que no cambien realización, acuses, responsables ni recordatorios; revisar snapshots, ETag y rollback. | Alta | NO EJECUTADA |
| W01-M02-HIST-CORRECT-01 | Corrección en clientes | Verificar recarga previa, datos concurrentes, reintento idéntico, errores y accesibilidad web/móvil. | Alta | NO EJECUTADA |
| I02-HIST-CORRECT-01 | Migración de correcciones | Contrastar tabla, claves, restricciones y modelo Prisma antes de aplicar migración 026. | Alta | NO EJECUTADA |

| A05-HIST-HISTORY-01 | Historial de correcciones | Comprobar propietario, aislamiento, cursores ajenos, versiones, contenido anterior y posterior, revocación y paginación. | Alta | NO EJECUTADA |
| W01-M02-HIST-HISTORY-01 | Historial de correcciones en clientes | Verificar justificación, autor, fechas, paginación, errores y limpieza al cerrar sesión. | Alta | NO EJECUTADA |

| A04-OWNED-SESSION-01 | Consultas de agenda propia | Comprobar revocación concurrente antes de devolver calendario o listado y aislamiento entre sesiones. | Alta | NO EJECUTADA |
| W01-M02-HIST-SESSION-01 | Corrección y ciclo de sesión | Comprobar cierre de pantalla o sesión durante carga y envío, sin aplicar respuestas tardías. | Alta | NO EJECUTADA |

| A05-HIST-ENDED-01 | Corrección de cita pasada | Verificar fin explícito anterior al reloj del servidor, frontera exacta, citas sin fin y rechazadas, concurrencia y preservación de avisos/acuses. | Alta | NO EJECUTADA |
| W01-M02-HIST-ENDED-01 | Corrección de cita pasada en clientes | Comprobar discrepancia de reloj del dispositivo, visibilidad de controles y rechazo seguro del servidor. | Alta | NO EJECUTADA |

| A05-HIST-ACK-01 | Corrección y acuses previos | Comprobar que una cita pasada no realizada con responsables vigentes o solicitudes pendientes rechace la corrección y preserve todos los acuses. | Alta | NO EJECUTADA |
| A05-HIST-ACK-02 | Concurrencia de corrección | Comprobar carreras con asignación, solicitudes y revocación de sesión antes de modificar datos históricos. | Alta | NO EJECUTADA |

| A06-REQUEST-EXPIRY-01 | Solicitudes vencidas y agenda | Comprobar vencimiento exacto y posterior en finalización, corrección, eliminación, restauración y categorías; solicitudes vigentes deben seguir bloqueando. | Alta | NO EJECUTADA |
| A06-REQUEST-EXPIRY-02 | Concurrencia de caducidad | Comprobar bloqueo de filas, sesión revocada, reloj tras espera, rechazo de aprobación vencida y preservación del historial sin resurrección. | Alta | NO EJECUTADA |

| A06-REQUEST-HISTORY-01 | Historial del propietario | Comprobar acceso del propietario tras revocación, privatización y eliminación; rechazar al asistente revocado o privado y evitar acceso cruzado. | Alta | NO EJECUTADA |
| A06-REQUEST-HISTORY-02 | Vencimiento y revocación | Comprobar que una solicitud vencida no cambie a cancelada por revocación, que las vigentes sí se cancelen y que privacidad ignore solo vencidas. | Alta | NO EJECUTADA |

| A06-DELEGATE-CREATE-01 | Crear cita en representación | Comprobar propietario, vínculo vigente/revocado, aislamiento de agendas, tipo compartido, actor de auditoría, RPO e idempotencia por asistente. | Alta | NO EJECUTADA |
| A06-DELEGATE-CREATE-02 | Cruces y concurrencia | Comprobar cruces privados sin detalles, confirmación renovada, categorías ajenas/retiradas y revocación durante la transacción. | Alta | NO EJECUTADA |
| W01-M02-DELEGATE-CREATE-01 | Creación delegada en clientes | Verificar selección de propietario, fechas/zona, confirmación de cruces, reintentos, pérdida de vínculo y sesión. | Alta | NO EJECUTADA |
| I02-DELEGATE-CREATE-01 | Migración 027 | Comparar restricciones, claves y modelo Prisma con SQL antes de generar cambios o aplicarla. | Alta | NO EJECUTADA |

| A06-DELEGATE-CATEGORY-01 | Catálogo de propietario vinculado | Comprobar vínculo activo/revocado, categorías retiradas, cursores ajenos, aislamiento y sesión revocada. | Alta | NO EJECUTADA |
| W01-M02-DELEGATE-CATEGORY-01 | Categorías al crear por asistente | Comprobar selección 0–10, cambio de propietario, paginación, retirada concurrente y reintento del mismo payload. | Alta | NO EJECUTADA |

| A06-DELEGATE-CIVIL-01 | Creación civil delegada | Comprobar vínculo vigente/revocado, propietario, fechas civiles, fin exclusivo, idempotencia, actor y RPO. | Alta | NO EJECUTADA |
| A06-DELEGATE-CIVIL-02 | Consulta civil compartida | Comprobar exclusión de privadas, aislamiento, revocación, rangos, cursor ajeno y paginación. | Alta | NO EJECUTADA |
| W01-M02-DELEGATE-CIVIL-01 | Citas civiles en clientes | Comprobar selección de propietario, formularios sin hora inventada, cambio de vínculo, errores y reintentos. | Alta | NO EJECUTADA |
| I02-DELEGATE-CIVIL-01 | Migración 028 | Contrastar restricciones, claves, relaciones y modelo Prisma antes de aplicar o generar cambios. | Alta | NO EJECUTADA |

| A05-CIVIL-CATEGORY-01 | Categorías civiles | Comprobar selección 0–10, duplicados, propietario, categoría retirada y reproducción idempotente para citas propias y delegadas. | Alta | NO EJECUTADA |
| A05-CIVIL-CATEGORY-02 | Historia y concurrencia | Comprobar referencias históricas, aislamiento, intento de retiro, vínculo revocado, rollback y RPO. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-CATEGORY-01 | Categorías civiles en clientes | Comprobar selección, cambios de propietario, paginación, nombres y errores en web y móvil. | Alta | NO EJECUTADA |
| I02-CIVIL-CATEGORY-01 | Migración 029 | Contrastar claves, referencias y modelos Prisma con SQL antes de aplicar o generar cambios. | Alta | NO EJECUTADA |

| A05-CIVIL-SEARCH-CAT-01 | Búsqueda civil por categoría | Comprobar filtro propio, categoría ajena o retirada, coincidencia literal/tolerante por nombre, paginación y rangos civiles. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-SEARCH-CAT-01 | Filtro civil en clientes | Comprobar categoría sin texto en literal, texto obligatorio en tolerante, cambio de tipo y paginación. | Alta | NO EJECUTADA |

| A05-AVAIL-CIVIL-01 | Disponibilidad de día completo | Comprobar fechas exclusivas, unión de intervalos, busy falso, rangos y límite sin revelar detalles o identificadores privados. | Alta | NO EJECUTADA |
| A05-AVAIL-CIVIL-02 | Autorización y cobertura | Comprobar vínculo y sesión revocados, aislamiento y cobertura incompleta sin revelar existencia de otros tipos privados. | Alta | NO EJECUTADA |
| W01-M02-AVAIL-CIVIL-01 | Disponibilidad civil en clientes | Comprobar fechas, cambio de propietario, errores y advertencia de cobertura incompleta. | Alta | NO EJECUTADA |

| A05-CIVIL-EDIT-01 | Edición civil propia | Comprobar propiedad, dirección, revisión, idempotencia, zona extrema UTC+14 y rechazo de fechas actuales/pasadas o ambiguas. | Alta | NO EJECUTADA |
| A05-CIVIL-EDIT-02 | Historia y concurrencia civil | Comprobar conservación de fechas, visibilidad y categorías, snapshots, sesión revocada, RPO y rollback. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-EDIT-01 | Edición civil en clientes | Comprobar carga fresca, confirmación, reintento, conflictos y cambios de sesión en web y móvil. | Alta | NO EJECUTADA |
| I02-CIVIL-EDIT-01 | Migración 030 | Comparar restricciones, claves y modelo Prisma antes de aplicarla o generar cambios. | Alta | NO EJECUTADA |

| A05-CIVIL-CAT-EDIT-01 | Cambiar categorías civiles | Comprobar 0–10, categoría ajena/retirada, historial, revisión, idempotencia y conjuntos con referencias retiradas. | Alta | NO EJECUTADA |
| A05-CIVIL-CAT-EDIT-02 | Concurrencia y fechas | Comprobar retiro concurrente, revocación de sesión, frontera UTC+14, RPO y rollback. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-CAT-EDIT-01 | Selección de categorías existentes | Comprobar carga preserva selección, paginación, categorías históricas y reintento. | Alta | NO EJECUTADA |
| I02-CIVIL-CAT-BACKFILL-01 | Migración 031 | Comprobar conjuntos vacíos previos y conservación de asociaciones/historial sin sobrescritura. | Alta | NO EJECUTADA |

| A05-CIVIL-REVISION-01 | Revisiones civiles propias | Comprobar propiedad, actor, categorías por versión, cursores ajenos, revocación de sesión y paginación. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-REVISION-01 | Historial civil en clientes | Comprobar versiones, categorías, cambios, errores y limpieza de datos al cerrar sesión. | Alta | NO EJECUTADA |

| A05-CIVIL-DELETE-01 | Eliminación civil | Comprobar propiedad, privacidad, fecha futura, idempotencia entre operaciones, RPO, versión, retención y rollback. | Alta | NO EJECUTADA |
| A05-CIVIL-DELETE-02 | Exclusión y restauración | Comprobar exclusión en listas, búsquedas y disponibilidad; historial y bloqueo ante otras citas activas. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-DELETE-01 | Eliminación civil en clientes | Comprobar advertencia, confirmación, reintento, sesión y restauración restringida. | Alta | NO EJECUTADA |
| I02-CIVIL-DELETE-01 | Migración 032 | Contrastar modelo, restricciones y retención antes de aplicar. | Alta | NO EJECUTADA |
| A05-CIVIL-RESTORE-RANGE-01 | Filtrado de posibles cruces | Comprobar fechas civiles disjuntas y solapadas, eventos con y sin fin, límites UTC extremos, intervalos multidiarios y cambios concurrentes. | Alta | NO EJECUTADA |
| A05-CATEGORY-RETIRE-HISTORY-01 | Retiro con historial | Comprobar citas eliminadas, canceladas y finalizadas, referencias históricas, restauración, citas activas, concurrencia, RPO y revisión. | Alta | NO EJECUTADA |
| A05-CATEGORY-RETIRED-PRESERVE-01 | Categorías históricas TIMED | Comprobar restauración, preservación de referencias retiradas, rechazo de modificación ambigua y de nuevas asociaciones retiradas, concurrencia y RPO. | Alta | NO EJECUTADA |
| W01-M02-CATEGORY-RETIRED-01 | Referencias retiradas | Comprobar información y bloqueo del selector en clientes, recarga tras cambio de cita y aislamiento de sesión. | Alta | NO EJECUTADA |
| A05-CATEGORY-RETIRE-PAST-01 | Retiro con citas pasadas | Comprobar fin exclusivo conocido, sin fin, fechas civiles actuales/pasadas en zonas extremas, días completos, reloj regresivo y concurrencia. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-DELETED-HISTORY-01 | Historial de citas civiles eliminadas | Comprobar paginación, sesión revocada, aislamiento entre propietarios y acceso a revisiones desde la lista de recuperación. | Alta | NO EJECUTADA |
| W01-M02-RECURRENCE-ASYNC-01 | Vista previa asíncrona | Comprobar doble pulsación, cambio de pantalla/sesión durante solicitud, paginación y respuestas tardías. | Alta | NO EJECUTADA |
| W01-M02-RECURRENCE-WINDOW-01 | Rango de vista previa civil | Comprobar inicio de consulta anterior/posterior al inicio de serie, ventana vacía, paginación con escaneo limitado, límites COUNT/UNTIL y reinicio al editar. | Media | NO EJECUTADA |
| A05-CIVIL-VISIBILITY-01 | Visibilidad civil | Comprobar propietario, vínculo, confirmación, fecha futura, versión, idempotencia cruzada, exclusión de compartidas, bloqueo concurrente y RPO. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-VISIBILITY-01 | Visibilidad civil en clientes | Comprobar aviso de acceso, confirmación, reintento, sesión y actualización tras cambio. | Alta | NO EJECUTADA |
| A05-CIVIL-VISIBILITY-02 | Dependencias futuras de privatización | Verificar revocación atómica de asignaciones, avisos y solicitudes cuando se implementen para citas civiles. | Alta | NO EJECUTADA |
| A05-CIVIL-DELETE-SHARED-01 | Eliminación civil compartida | Comprobar confirmación, revocación de lectura concurrente, restauración privada, historial y no reactivación de accesos históricos. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-DELETE-SHARED-01 | Confirmación de eliminación compartida | Comprobar aviso, sesión, reintentos y visibilidad restaurada en web y móvil. | Alta | NO EJECUTADA |
| A05-CIVIL-HISTORICAL-01 | Corrección histórica civil | Comprobar propiedad, fecha inequívoca y fin exclusivo, fronteras UTC, versión e historial, justificación, idempotencia, concurrencia, RPO y rollback. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-HISTORICAL-01 | Corrección histórica civil en clientes | Comprobar consulta paginada, preparación, reintento, sesión, recuperación de errores y conservación de datos. | Alta | NO EJECUTADA |
| I02-CIVIL-HISTORICAL-01 | Migración 033 | Revisar claves, restricciones, relaciones y modelo Prisma antes de aplicar o generar migración diferencial. | Alta | NO EJECUTADA |
| A05-CIVIL-CANCEL-01 | Cancelación civil | Comprobar propietario, fecha futura, confirmación, versión, idempotencia cruzada, visibilidad, historial, estados y RPO. | Alta | NO EJECUTADA |
| A05-CIVIL-CANCEL-02 | Efectos de cancelación civil | Comprobar disponibilidad, búsquedas, retiro de categorías, restauración y concurrencia; incorporar avisos y responsables al implementarlos. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-CANCEL-01 | Cancelación civil en clientes | Comprobar confirmación, estado, reintento y cambios de sesión en web/móvil. | Alta | NO EJECUTADA |
| I02-CIVIL-CANCEL-01 | Migración 034 | Contrastar restricciones de operación, estado y modelo Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A05-CIVIL-COMPLETE-01 | Finalización civil manual | Comprobar propietario, confirmación, idempotencia, versión, estados, actor, concurrencia, RPO y conservación de historia. | Alta | NO EJECUTADA |
| A05-CIVIL-COMPLETE-02 | Cita civil realizada | Comprobar corrección histórica sin reapertura, categorías, citas futuras, disponibilidad y dependencias de avisos/responsables futuras. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-COMPLETE-01 | Finalización civil en clientes | Comprobar aviso, estado, reintentos, respuesta tardía y aislamiento de sesión. | Alta | NO EJECUTADA |
| I02-CIVIL-COMPLETE-01 | Migración 035 | Revisar claves, restricciones, tablas y modelo Prisma antes de aplicar. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-STATE-VIEWS-01 | Estados civiles en calendario y búsqueda | Comprobar estados cancelado/realizado, paginación, fechas multidiarias, sesión, respuestas inválidas y ausencia de detalles en disponibilidad. | Alta | NO EJECUTADA |
| A05-CIVIL-STATE-SEARCH-01 | Búsqueda civil por estado | Comprobar resultados cancelados y realizados en búsquedas literal/tolerante, cursores y aislamiento de propietario. | Alta | NO EJECUTADA |
| W01-M02-RANGE-STATE-01 | Estado en búsqueda por rango | Comprobar canceladas y realizadas TIMED/DATE_ONLY/ALL_DAY, límites exclusivos, paginación, doble pulsación y sesión. | Alta | NO EJECUTADA |
| A05-SEARCH-TIMED-STATE-01 | Estado TIMED en búsquedas | Comprobar estado realizado en búsquedas literal/tolerante, propietario y cursores. | Alta | NO EJECUTADA |
| A05-CIVIL-COMPLETE-HISTORY-01 | Consulta de finalización civil | Comprobar propiedad, sesión revocada, ausencia de registro, cita eliminada, aislamiento y datos mínimos. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-COMPLETE-HISTORY-01 | Finalización civil en historial | Comprobar carga, errores, fechas, sesión y limpieza de datos en web/móvil. | Alta | NO EJECUTADA |
| A05-CIVIL-DATES-01 | Edición temporal civil | Comprobar tipo, fechas civiles, final exclusivo, ocupación, propiedad, estados, versión, idempotencia cruzada, historial y RPO. | Alta | NO EJECUTADA |
| A05-CIVIL-DATES-02 | Cruces temporales civiles | Comprobar intervalos, puntos sin fin, zonas extremas, canceladas, concurrencia y límites antes de aplicar. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-DATES-01 | Edición de fechas en clientes | Comprobar confirmación, datos inválidos, reintento, paginación y cambios de sesión. | Alta | NO EJECUTADA |
| A06-CIVIL-SHARED-DETAIL-01 | Detalle civil compartido | Comprobar vínculo vigente, propietario, privacidad, eliminación, revocación concurrente, sesión y aislamiento; historial no accesible. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-SHARED-DETAIL-01 | Detalle civil compartido en clientes | Comprobar carga, cierre, pérdida de acceso, descarte de listas y respuestas tardías. | Alta | NO EJECUTADA |
| W01-M02-RANGE-FILTERS-01 | Filtros combinados por rango | Comprobar texto, categoría, responsable TIMED, estados, paginación, límites y cambios de sesión en web/móvil. | Alta | NO EJECUTADA |
| A05-TOLERANT-RANGE-01 | Búsqueda tolerante por rango | Comprobar intervalos, extremos exclusivos, citas sin fin, fecha civil, acentos, categorías, responsable, cursores y aislamiento. | Alta | NO EJECUTADA |
| W01-M02-TOLERANT-RANGE-01 | Búsqueda tolerante por rango en clientes | Comprobar texto obligatorio, distancia, filtros, páginas vacías con continuación y cambios de sesión. | Alta | NO EJECUTADA |
| A05-PRIORITY-SEARCH-01 | Filtro de prioridad | Comprobar prioridades, búsqueda sin texto literal, rango, cursores, categoría, responsable, aislamiento y tolerancia. | Alta | NO EJECUTADA |
| W01-M02-PRIORITY-SEARCH-01 | Prioridad en resultados | Comprobar filtro y distinción urgente en web/móvil con paginación y sesión. | Alta | NO EJECUTADA |
| A05-MODALITY-CATALOG-01 | Catálogo de modalidades | Comprobar propietario, asistente y revocación de vínculo, unicidad por propietario, versiones, idempotencia, concurrencia y RPO. | Alta | NO EJECUTADA |
| A05-MODALITY-CATALOG-02 | Historia y retiro de modalidad | Comprobar historial, nombres retirados y bloqueo por referencias activas antes de incorporar modalidades a citas. | Alta | NO EJECUTADA |
| W01-M02-MODALITY-CATALOG-01 | Catálogo en clientes | Comprobar alta, edición, retiro confirmado, reintento, paginación y limpieza por cambio de propietario/sesión. | Alta | NO EJECUTADA |
| I02-MODALITY-CATALOG-01 | Migración 036 | Revisar claves, nombres, restricciones, relaciones y modelo Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A05-CIVIL-CUSTOM-MODALITY-01 | Modalidad civil personalizada | Comprobar creación propia/delegada, vínculo, propietario, modalidad retirada o ajena, edición, snapshots y concurrencia. | Alta | NO EJECUTADA |
| A05-CIVIL-CUSTOM-MODALITY-02 | Retiro y restauración | Comprobar bloqueo por cita activa, referencia histórica, renombre, restauración de cita eliminada y RPO. | Alta | NO EJECUTADA |
| W01-M02-CIVIL-CUSTOM-MODALITY-01 | Selector civil personalizado | Comprobar catálogo, paginación, selección, sesiones, cambios de propietario y datos históricos. | Alta | NO EJECUTADA |
| I02-CIVIL-CUSTOM-MODALITY-01 | Migración 037 | Contrastar CHECK, FK compuesta, compatibilidad de datos y modelo Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A05-TIMED-CUSTOM-MODALITY-01 | Modalidad personalizada TIMED | Comprobar creación y edición propia, creación delegada, vínculo, modalidad ajena/retirada, cruces, idempotencia y RPO. | Alta | NO EJECUTADA |
| A05-TIMED-CUSTOM-MODALITY-02 | Retiro e historial TIMED | Comprobar retiro con referencias activas, nombre asignado, renombre, revisiones y restauración. | Alta | NO EJECUTADA |
| W01-M02-TIMED-CUSTOM-MODALITY-01 | Selector TIMED en clientes | Comprobar selección, carga paginada, preservación histórica, sesiones y acceso delegado. | Alta | NO EJECUTADA |
| I02-TIMED-CUSTOM-MODALITY-01 | Migración 038 | Contrastar CHECK, FK compuesta, compatibilidad de datos y Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A05-MODALITY-RETIRE-PAST-01 | Retiro de modalidades con citas pasadas | Comprobar fechas civiles, zonas extremas, fin exclusivo TIMED, citas sin fin, concurrencia, reloj regresivo y conservación de referencia. | Alta | NO EJECUTADA |
| A05-MODALITY-HISTORY-01 | Historial de modalidades | Comprobar propietario, modalidad retirada, actor, paginación, sesión revocada y aislamiento de asistentes. | Alta | NO EJECUTADA |
| W01-M02-MODALITY-HISTORY-01 | Historia en clientes | Comprobar revisiones, identificador, páginas, nombres históricos y limpieza por cambio de sesión. | Alta | NO EJECUTADA |
| A05-MODALITY-RETIRED-LIST-01 | Modalidades retiradas | Comprobar propiedad, cursores, sesión, aislamiento y que no aparezcan como opciones nuevas. | Alta | NO EJECUTADA |
| W01-M02-MODALITY-RETIRED-LIST-01 | Historia desde retiradas | Comprobar listado, paginación, selección, respuestas tardías y limpieza al cerrar sesión. | Alta | NO EJECUTADA |

| A05-APPOINTMENT-CONTACT-01 | Contacto de citas | Crear y editar TIMED y civiles propias y delegadas; comprobar modalidad compatible, campos vacíos, límite y conservación o limpieza explícita del contacto. | Alta | NO EJECUTADA |
| A05-APPOINTMENT-CONTACT-02 | Privacidad y concurrencia | Verificar vínculo activo, revocación, aislamiento, acceso a detalles frente a disponibilidad, idempotencia, cambios concurrentes, historial y RPO. | Alta | NO EJECUTADA |
| W01-M02-APPOINTMENT-CONTACT-01 | Contacto en clientes | Verificar formularios y detalles web/móvil, aviso al cambiar modalidad, reintentos y presentación como texto sin navegación ni marcación automática. | Alta | NO EJECUTADA |
| I02-APPOINTMENT-CONTACT-01 | Migración 039 | Contrastar CHECK y compatibilidad de datos y Prisma; aplicar solo en entorno autorizado antes de activar versiones dependientes. | Alta | NO EJECUTADA |

| ML09-VOICE-ADMISSION-01 | Admisión STT | Solicitar NLU por defecto y STT explícito; comprobar validación estricta, límites compartidos, sesión, vínculo, RPO y rechazo de audio o campos adicionales. | Alta | NO EJECUTADA |
| ML09-VOICE-CANCEL-01 | Cancelación tras revocar vínculo | Cancelar trabajo propio con sesión original después de revocación; comprobar aislamiento entre sesiones, carrera con revocación y conservación de plaza activa hasta parada confirmada. | Alta | NO EJECUTADA |

| M01-CALENDAR-NATIVE-01 | Calendario móvil nativo | Abrir y navegar por día, semana y mes; comprobar paginación civil, estados, prioridad, sesiones y cambios de período. | Alta | NO EJECUTADA |
| W01-M01-TIME-12H-01 | Visualización de hora | Comprobar AM/PM en idiomas soportados y zonas con medianoche, mediodía y horario de verano; verificar que transporte y fechas civiles no cambian. | Alta | NO EJECUTADA |

| W01-M01-CALENDAR-TIMED-RANGE-01 | Citas con hora por ventana | Comprobar rangos de día, semana y mes; zonas y cambios DST, extremos inclusivo/exclusivo, citas sin fin y multidiarias. | Alta | NO EJECUTADA |
| W01-M01-CALENDAR-TIMED-RANGE-02 | Paginación y sesión | Comprobar más de 50 resultados, renovación tras mutaciones, cambio rápido de rango, errores, reintento, cierre de sesión y aislamiento entre propietarios. | Alta | NO EJECUTADA |

| W01-M01-CALENDAR-OPEN-01 | Abrir desde calendario | Seleccionar citas con hora en día, semana y mes; comprobar detalle, accesibilidad, bloqueo durante edición y respuesta a sesión caducada. | Alta | NO EJECUTADA |
| M01-DETAIL-RACE-01 | Respuestas móviles tardías | Seleccionar dos citas rápidamente, introducir ID inválido o cerrar sesión durante la consulta; solo el último resultado autorizado puede aparecer. | Alta | NO EJECUTADA |

| W01-M01-CALENDAR-CIVIL-DETAIL-01 | Abrir cita civil desde calendario | Consultar citas de fecha y día completo; comprobar datos, estados, contacto, páginas, sesión revocada, selección rápida y aislamiento por propietario. | Alta | NO EJECUTADA |

| A05-CIVIL-SERIES-DRAFT-01 | Borradores de recurrencia | Crear y consultar borradores propios con regla válida, idempotencia, sesión, aislamiento, categorías, modalidad, continuidad y RPO. | Alta | NO EJECUTADA |
| W01-M01-CIVIL-SERIES-DRAFT-01 | Borradores en clientes | Comprobar formulario, coincidencia de fechas, reintentos con misma clave, paginación y comunicación inequívoca de que no hay citas programadas. | Alta | NO EJECUTADA |
| I02-CIVIL-SERIES-DRAFT-01 | Migración 040 | Revisar compatibilidad Prisma, JSON, propiedad y claves foráneas antes de aplicar. | Alta | NO EJECUTADA |
| M01-OFFLINE-SCOPE-UUID-01 | Sesión y conflictos sin conexión | Comprobar UUID equivalente sin distinguir mayúsculas, aislamiento de cuentas y contenido autorizado actual en resolución de conflicto. | Alta | NO EJECUTADA |
| W01-THEME-CONTROLS-01 | Tema y accesibilidad | Comprobar controles nativos, áreas de texto, foco y colores forzados en modos claro, oscuro y automático. | Media | NO EJECUTADA |

| A05-SERIES-DRAFT-PROJECTION-01 | Proyección civil | Comprobar ventanas, ocurrencias que inician antes del rango, duración y fin exclusivo, paginación, límites y fechas irrepresentables. | Alta | NO EJECUTADA |
| A05-SERIES-DRAFT-INSPECTION-01 | Inspección de borrador | Comprobar aislamiento, integridad, categorías/modalidad retiradas, zona civil, revocación y revalidación en futura activación. | Alta | NO EJECUTADA |
| W01-M01-SERIES-DRAFT-DETAIL-01 | Detalle e inspección | Comprobar estados, paginación, consultas tardías, contenido autorizado y mensaje de inactividad en web/móvil. | Alta | NO EJECUTADA |
| M01-READ-REFRESH-01 | Lecturas POST móviles | Comprobar renovación de sesión para calendario, búsqueda y vista previa, aislamiento y rechazo de rutas de mutación en la lista permitida. | Alta | NO EJECUTADA |
| M01-OFFLINE-MODALITY-01 | Preparación offline | Comprobar modalidades y contactos compatibles, identificación de modalidad, claves repetidas y conflictos sin activar almacenamiento offline. | Alta | NO EJECUTADA |

| A05-CIVIL-SERIES-IDENTITY-01 | Identidad de series | Comprobar revisión vigente, referencias históricas, unicidad de ordinal/cita y aislamiento de propietario en migración 041. | Alta | NO EJECUTADA |
| A05-CIVIL-SERIES-CHANGE-PLAN-01 | Plan de cambios | Comprobar alcances, ocurrencias pasadas/realizadas, fecha civil ambigua, estados terminales y entradas duplicadas; revalidar transacción futura. | Alta | NO EJECUTADA |
| W01-M01-SERIES-PROJECTION-01 | Proyección de borrador | Comprobar rangos, paginación, cambio de selección, fin exclusivo, sesión y advertencia de que no crea citas. | Alta | NO EJECUTADA |
| A06-REMINDER-CANCEL-01 | Cancelación de recordatorio | Comprobar confirmación, reintento, propietario, RPO y carrera con intento de entrega incierto; no afirmar cancelación tras entrega. | Alta | NO EJECUTADA |

| A05-CIVIL-DRAFT-DISCARD-01 | Descartar borrador | Confirmación, idempotencia y reintento, claves reutilizadas, aislamiento, lectura concurrente, cancelación de edición y RPO. | Alta | NO EJECUTADA |
| I02-CIVIL-DRAFT-DISCARD-01 | Migración 042 | Revisar pares de campos, unicidad, datos previos, retención de tombstone y compatibilidad Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A06-REQUEST-ROLE-01 | Rechazo y retiro | Verificar propietario/solicitante, estados pendientes y terminales, revocación concurrente, confirmación y reintento sin ampliar permisos. | Alta | NO EJECUTADA |
| A06-REMINDER-RECIPIENTS-01 | Destinatarios | Verificar propietario, responsables activos, paginación, revisión, privatización, revocación y cambios concurrentes antes de confirmar. | Alta | NO EJECUTADA |

| A06-INITIAL-REMINDER-BATCH-01 | Selección inicial atómica | Confirmar propietario/responsables preseleccionados, cambios, paginación, revocación/revisión concurrente, idempotencia y aislamiento. | Alta | NO EJECUTADA |
| A06-INITIAL-REMINDER-BATCH-02 | Cómputo de avisos | Comprobar unión y deduplicación por destinatario, máximo 20, intervalos vencidos, fallo sin escrituras parciales, preferencias generales y RPO. | Alta | NO EJECUTADA |
| I02-INITIAL-REMINDER-BATCH-01 | Migración 043 | Revisar claves, unicidad, retención de recibos y compatibilidad Prisma antes de aplicar. | Alta | NO EJECUTADA |
| A05-SERIES-REFERENCE-RETIRE-01 | Referencias recurrentes | Comprobar retiro de categorías/modalidades con series indefinidas, finitas pasadas y futuras, límite del escaneo, fechas civiles y concurrencia. | Alta | NO EJECUTADA |
| A06-COMPLETION-UNCERTAIN-DELIVERY-01 | Finalización con entrega incierta | Comprobar finalización propia/colectiva frente a intento sin reconciliar, cancelación de otros avisos y reintento seguro. | Alta | NO EJECUTADA |

| A06-REQUEST-COMPARE-01 | Comparación de propuesta | Comprobar datos actuales/propuestos, revisiones, expiración, privacidad, revocación de vínculo y sesión en detalle y buzón. | Alta | NO EJECUTADA |
| A06-REMINDER-EXISTING-BATCH-01 | Configuración existente | Comprobar 409 específico, no presentar reintento incierto, idempotencia del lote y bloqueo de modificación posterior. | Alta | NO EJECUTADA |
| ML06-CANDIDATE-QUALITY-01 | Informe NLU | Comprobar splits, duplicados, OOD, abstenciones, scores, métricas por intención/operación/riesgo y evitar contaminación del holdout. | Alta | NO EJECUTADA |
| ML06-CANDIDATE-ENTITY-01 | Métricas de entidades | Comprobar spans exactos, límites, entidades vacías, duplicadas, segmentos y separación de splits con datos autorizados. | Alta | NO EJECUTADA |

| W01-M01-CALENDAR-CIVIL-EDIT-01 | Edición desde calendario | Comprobar cambios, revisiones, selección simultánea, reintento incierto, RPO y actualización de ventana frente a respuestas tardías. | Alta | NO EJECUTADA |
| W01-POST-READ-REFRESH-01 | Renovación en consultas POST | Comprobar renovación para calendario, búsquedas y vistas previas; rechazar rutas de mutación y no repetir acciones de escritura. | Alta | NO EJECUTADA |
| ML05-TEMPORAL-EXPLICIT-01 | Resolución temporal | Comprobar fecha relativa, cambio de día/año, zonas ausentes, horas DST ambiguas/inexistentes y elección explícita de offset. | Alta | NO EJECUTADA |

| A06-ASSIGN-REMINDERS-PRESERVE-01 | Asignación y avisos | Comprobar conservación de avisos confirmados existentes, revisión, reservas, destinatario nuevo sin avisos, intentos inciertos e idempotencia. | Alta | NO EJECUTADA |
| W01-M01-CALENDAR-CIVIL-ACTIONS-01 | Acciones civiles desde calendario | Comprobar fechas, cancelación, finalización, visibilidad y eliminación; acceso, concurrencia, confirmación, reintento y bloqueo de acciones competidoras. | Alta | NO EJECUTADA |
| ML05-TEMPORAL-PREPARATION-01 | Preparación temporal | Comprobar fechas relativas y absolutas, fin civil exclusivo, horas DST ambiguas/inexistentes, desplazamiento explícito, zona ausente y revalidación posterior. | Alta | NO EJECUTADA |

| W01-M01-SEARCH-OPEN-01 | Abrir resultado propio | Comprobar búsqueda literal/tolerante y por rango, apertura de cita con hora, sesión revocada y bloqueo durante ediciones. | Alta | NO EJECUTADA |
| A06-SHARED-ACK-01 | Acuse compartido | Comprobar detalle compartido/asignado, confirmación, revisión, reintentos, revocación, privacidad y concurrencia. | Alta | NO EJECUTADA |
| ML05-TEMPORAL-DIALOGUE-01 | Preparación temporal aislada | Comprobar actor/propietario/sesión/diálogo, revisiones obsoletas, aclaración, cambio de zona/día y DST sin autorizar mutaciones. | Alta | NO EJECUTADA |

| A06-SHARED-COMPLETE-01 | Finalización propia compartida | Comprobar acuse previo, accesos, revocación, revisión, finalización parcial/colectiva y reintento incierto. | Alta | NO EJECUTADA |
| W01-M01-SEARCH-CIVIL-OPEN-01 | Detalle civil desde búsqueda | Comprobar resultados de fecha/día completo, operaciones pendientes, cambio de filtros y respuestas tardías tras edición. | Alta | NO EJECUTADA |
| ML05-TEMPORAL-CONTEXT-01 | Caducidad de contexto | Comprobar 30 minutos, reloj regresivo, sondeo sin renovación, cambio de ámbito/zona y aclaraciones obsoletas. | Alta | NO EJECUTADA |

| W01-M01-CATEGORY-FILTER-01 | Filtro de categorías | Comprobar selección única, paginación, categoría retirada mediante ID, sesión, aislamiento, búsquedas literal/tolerante y respuestas tardías. | Alta | NO EJECUTADA |
| W01-M01-RANGE-DISPLAY-01 | Resultados por rango | Comprobar validación de respuestas, horas de 12 horas, cambio de zona y representación de fechas civiles y fin exclusivo. | Alta | NO EJECUTADA |
| ML06-CALIBRATION-REPORT-01 | Informe candidato de calibración | Comprobar límites de intervalos, empates, ceros, probabilidades no normalizadas, separación de splits/OOD y protección del holdout. | Alta | NO EJECUTADA |

| A06-LINK-REVOKE-HISTORY-01 | Revocación con historial | Comprobar citas pasadas, canceladas, eliminadas y realizadas; conservar historia, revocar acceso, reasignar solo trabajo futuro y cancelar solicitudes. | Alta | NO EJECUTADA |
| W01-M01-SELF-ASSIGN-01 | Elegir propietario responsable | Comprobar sesión, selección explícita, carreras, versión, confirmación y reintento sin asignación automática. | Alta | NO EJECUTADA |
| ML08-INSTRUCTION-BATCH-01 | Preparación de instrucciones | Comprobar 0/1/5/6 instrucciones, Unicode, solapamientos, ambigüedad, DST, ámbito y confirmación independiente. | Alta | NO EJECUTADA |

| A06-RETURN-OWNER-ACK-01 | Acuse tras revocación | Comprobar devolución al propietario con acuse pendiente para la revisión vigente, histórico conservado, reintento y aislamiento de otros responsables. | Alta | NO EJECUTADA |
| W01-M01-ASSIGNEE-FILTER-01 | Filtro por responsable | Comprobar propietario/colaboradores vigentes, paginación, revocación, ámbito, entrada manual y búsquedas literal/tolerante. | Alta | NO EJECUTADA |
| ML09-TRANSCRIPTION-REVIEW-01 | Revisión de transcripción | Comprobar evaluación ausente, incertidumbre, edición, respuestas tardías, aislamiento, 5/6 instrucciones y confirmaciones independientes. | Alta | NO EJECUTADA |

| A05-TIMED-SHARED-RESTORE-01 | Eliminación y restauración TIMED | Comprobar cita compartida sin responsables, conversión a privada, visibilidad de comentarios, reintentos, revocación de acceso y restauración dentro de 90 días. | Alta | NO EJECUTADA |
| A05-TIMED-DELETE-DELIVERY-01 | Eliminación y entrega incierta | Comprobar que un intento no reconciliado bloquea la eliminación y que la operación sin intento cancela avisos sin duplicar efectos. | Alta | NO EJECUTADA |
| A05-TIMED-REVISION-CATEGORIES-01 | Historial de revisiones TIMED | Comprobar actor, conjunto vacío frente a historia desconocida, cambios sucesivos, restauración, categoría retirada, paginación y aislamiento del propietario en API, web y móvil. | Alta | NO EJECUTADA |
| A05-CIVIL-SERIES-DRAFT-EDIT-01 | Edición de borradores inactivos | Comprobar propiedad y sesión, campos conservados, versión concurrente, repetición idéntica y clave reutilizada, descarte concurrente, RPO cerrado y migración 044; verificar que no se creen citas ni recordatorios. | Alta | NO EJECUTADA |
| W01-M01-SERIES-DRAFT-EDIT-01 | Edición de borrador en clientes | Comprobar campos admitidos, límites, confirmación, respuesta incierta y reintento idéntico, conflicto, navegación y recarga en web y móvil. | Alta | NO EJECUTADA |
| A05-CIVIL-SERIES-DRAFT-DISCARD-VERSION-01 | Descarte de borrador editado | Comprobar que una edición concurrente rechaza el descarte de una versión anterior, que no se borra contenido y que reintentos con la misma clave y versión son idempotentes. | Alta | NO EJECUTADA |
| W01-M01-SERIES-DRAFT-FIELDS-01 | Campos adicionales de borrador | Comprobar fechas civiles y años bisiestos, final exclusivo, ocupado, prioridad, visibilidad, dirección y contacto, frecuencia y final, preservación de modalidad y categorías, y confirmación en ambos idiomas. | Alta | NO EJECUTADA |
| W01-M01-SERIES-DRAFT-REFERENCES-01 | Tipo y referencias de borrador | Comprobar cambio entre fecha y día completo, cambio de modalidad, limpieza de campos incompatibles, catálogos paginados, referencias retiradas conservadas o retiradas expresamente y reintento idéntico en ambas aplicaciones. | Alta | NO EJECUTADA |
| A05-SERIES-DRAFT-READ-VERSION-01 | Inspección y proyección con versión | Comprobar edición y descarte concurrentes entre detalle, inspección y páginas; impedir combinar versiones y exigir recarga, manteniendo aislamiento por propietario y sesión. | Alta | NO EJECUTADA |
| A05-CIVIL-OCCURRENCE-IDENTITY-01 | Identidad de ocurrencia materializada | Comprobar citas civiles independientes y de serie, fechas nominal y modificada, paginación, aislamiento entre propietarios y presentación web/móvil, sin atribuir identidad a otra cita. | Alta | NO EJECUTADA |
| W01-M01-DRAFT-EDIT-REVIEW-01 | Confirmación de edición de borrador | Comprobar que web/móvil muestran tipo, fechas, datos, recurrencia y referencias del cuerpo pendiente antes de confirmar y reintentar. | Media | NO EJECUTADA |
| A04-LOGIN-EXPIRY-LOCK-01 | Caducidad al emitir sesión | Comprobar espera de bloqueo, desafío expirado, rollback de emisión y revocación previa, selección de sesión y revalidación del listado frente a revocación concurrente. | Alta | NO EJECUTADA |
| A06-REQUEST-RESOLUTION-NOTICE-01 | Avisos de rechazo y retirada | Comprobar destinatarios, transacción y rollback, carreras de resolución, idempotencia, migración 045, revocación de vínculo y autorización de detalle en web/móvil. | Alta | NO EJECUTADA |
| A06-REASSIGNMENT-REQUEST-01 | Solicitud de reasignación | Comprobar asignación y vínculos vigentes del mismo propietario, destinatario duplicado, revocación, reingreso, concurrencia, reintento, presentación y que la cita no cambie sin aprobación. | Alta | NO EJECUTADA |
| A06-APPROVAL-TRANSACTION-01 | Aprobación con OTP | Comprobar intento inválido, sesión, vencimiento, RPO, rollback del resolvedor, consumo único, reautorización y efectos atómicos antes de habilitar un resolvedor. | Alta | NO EJECUTADA |
| A05-CIVIL-OCCURRENCE-SEARCH-01 | Identidad de ocurrencias en búsqueda | Comprobar búsquedas literal/tolerante y rango, filtros, paginación, cita independiente, referencia inválida y aislamiento entre propietarios en web/móvil. | Alta | NO EJECUTADA |
| A06-APPROVAL-TEXT-E2E-01 | Aprobación transaccional de texto | Comprobar OTP y admisión, usuario y sesión, caducidad bajo bloqueo, replay y clave reutilizada, concurrencia, rollback, edición y acuses, avisos, recordatorios inciertos, revocación y ausencia de aprobación de reasignaciones. | Crítica | NO EJECUTADA |
| A06-APPROVAL-CONFIG-CLIENT-01 | Configuración y clientes APPROVAL | Comprobar configuración incompleta, claves independientes, cuotas durables concurrentes, Resend, inicio incierto, confirmación, reenvío y replay, gestión del código en memoria y cierre de sesión en web/móvil. | Crítica | NO EJECUTADA |
| A06-APPROVAL-START-REPLAY-01 | Inicio de código idempotente | Comprobar concurrencia, fallo tras commit o envío, reintento sin duplicar correo, clave cruzada, caducidad, revocación, cuota y migración 048; ningún recibo conserva el código. | Alta | NO EJECUTADA |
| A06-APPROVAL-REASSIGN-01 | Aprobar reasignación | Comprobar OTP, versión, revocación/reinvitación de destino, solicitudes antiguas, responsables finalizados, recordatorios inciertos, acuses, conservación de historial, efectos atómicos y reintento web/móvil. | Crítica | NO EJECUTADA |
| A06-REASSIGN-NOTIFICATIONS-01 | Avisos de reasignación | Comprobar destinatarios, transacción y rollback, revocación/reingreso, asignación original, consulta entrante, privacidad saliente y ausencia de push o recordatorios automáticos. | Alta | NO EJECUTADA |
| A04-LOGOUT-REFRESH-01 | Cierre con refresh | Comprobar sesión propia, refresh consumido o inválido, access vencido, concurrencia con rotación, revocación idempotente, purga segura local y fallo de red en web/móvil. | Alta | NO EJECUTADA |
| M01-ASSIGNED-REQUEST-SELECT-01 | Elegir asignación para solicitud | Comprobar paginación, vínculo revocado, selección propia, cambio manual de cita, sesión y destino en móvil. | Alta | NO EJECUTADA |
| A06-NEW-ASSIGNEE-REMINDERS-01 | Confirmar recordatorios del nuevo responsable | Comprobar confirmación explícita, deduplicación, 20/21 intervalos, vencimientos, rollback, idempotencia, historial previo, revocación y edición concurrentes, sesión y ausencia de envío. | Crítica | NO EJECUTADA |
| A04-REVOKE-OTHER-SESSIONS-01 | Cerrar otras sesiones | Comprobar confirmación, aislamiento, sesión actual conservada, emisión/rotación/revocación simultáneas, expiración y dispositivos push en web/móvil. | Alta | NO EJECUTADA |
| A05-CIVIL-EDIT-REPLAY-CLOSED-01 | Reintento de edición civil | Comprobar respuesta perdida y cierre posterior, clave alterada, propiedad y sesión vigentes y rechazo de nuevas ediciones sobre cita cerrada. | Alta | NO EJECUTADA |
| A06-DIRECT-ASSIGNMENT-REMINDERS-01 | Recordatorios de asignación directa | Comprobar propietario y colaborador, confirmación explícita, avisos neutrales, reintentos, historia previa, aislamiento y ausencia de envío; migración 051. | Alta | NO EJECUTADA |
| A05-CIVIL-TYPE-CONVERSION-01 | Cambio de tipo civil | Comprobar ambos sentidos, final exclusivo, ocupado, límites, cruces, versión, reintento, propiedad y bloqueo de ocurrencias de serie. | Alta | NO EJECUTADA |
| A04-RECOVERY-EXPIRY-COMMIT-01 | Caducidad en recuperación | Comprobar esperas de bloqueo, caducidad de sesión/desafío/comprobante, rollback de códigos y preservación del conjunto anterior. | Crítica | NO EJECUTADA |
| A04-REAUTH-START-REPLAY-01 | Reintento de reautenticación | Comprobar inicio con respuesta perdida, contraseña y admisión repetidas, desafío vencido, clave cruzada, sesión, ausencia de secretos en recibo y migración 052. | Alta | NO EJECUTADA |
| A06-REMINDER-NONE-01 | Decisión sin recordatorios | Comprobar confirmación, preferencias generales, historial cancelado, avisos activos, idempotencia y rollback; ningún aviso se programa ni reactiva. | Alta | NO EJECUTADA |
| A05-DELETE-WITH-ASSIGNEES-01 | Eliminar cita con responsables | Comprobar vista de impacto y versión, cambios concurrentes, retiro auditado, solicitudes y entregas inciertas, restauración sin reactivar y aislamiento. | Crítica | NO EJECUTADA |
| A05-CANCEL-WITH-ASSIGNEES-01 | Cancelación compartida | Comprobar responsables, historial, solicitudes vigentes, avisos vencidos o inciertos, revocación de sesión, concurrencia y replay sin efectos duplicados. | Alta | NO EJECUTADA |
| A06-REMINDER-KEEP-01 | Conservar avisos existentes | Comprobar snapshot de IDs y fechas, límites, vencimientos, entrega incierta, reingreso, concurrencia y reintento sin duplicar ni reactivar. | Alta | NO EJECUTADA |
| A04-REAUTH-RESUME-01 | Reabrir reautenticación | Comprobar misma sesión y contraseña, clave nueva o repetida, desafío vigente o vencido, otra sesión, cuotas, ausencia de reenvío y migración 056. | Alta | NO EJECUTADA |
| A05-SHARED-EDIT-REMINDERS-01 | Edición compartida y avisos | Comprobar consentimiento, vínculos, solicitudes, entrega incierta, acuses, versión, reintento, ausencia de cambios y cancelación de avisos sin reprogramación automática. | Crítica | NO EJECUTADA |
| A06-ASSIGNMENT-PROGRESS-NOTICE-01 | Avisos de acuse y finalización | Comprobar destinatario, versión, reintentos, nueva revisión, revocación, concurrencia, rollback, aislamiento y migración 057. | Alta | NO EJECUTADA |
| A04-EXPIRED-SESSION-PUSH-01 | Contención de sesiones vencidas | Comprobar LOGIN y refresh concurrentes, sesión vigente conservada, rollback, limpieza push y aislamiento de cuentas. | Alta | NO EJECUTADA |
