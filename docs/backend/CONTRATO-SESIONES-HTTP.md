# A04 — transporte de renovación y cierre

**Estado de implementación: WIP.** La tabla siguiente conserva el contrato
objetivo aprobado; no describe por completo el comportamiento actualmente
implementado. En particular, el cierre de la sesión actual tiene una brecha
entre el objetivo y la integración experimental indicada al final.

El router opcional se monta mediante `createSessionHttpApp` al recibir sus
dependencias de ciclo de sesión. Sin ellas, sus rutas no están disponibles.
El servidor configura el canal, el reloj, una clave CSRF dedicada de al menos
32 bytes y una comprobación transaccional de protección de escritura.

| Ruta | Entrada | Resultado |
|---|---|---|
| `GET /api/v1/auth/csrf` | Cookie refresh web vigente y no consumida | `200 {csrfToken}` ligado a la sesión; canal móvil `404`. |
| `POST /api/v1/auth/refresh` | Refresh de la sesión y cuerpo JSON estricto `{}` | Web `204` con cookies renovadas; móvil `200 {accessToken,refreshToken}`. |
| `POST /api/v1/auth/logout` | Refresh de la sesión y cuerpo JSON estricto `{}` | `204` tras revocar la sesión; en web expira ambas cookies. |
| `GET /api/v1/auth/sessions` | Access vigente | `200 {sessions:[{id,deviceLabel,lastActivityAt}]}` con sesiones activas propias. |
| `DELETE /api/v1/auth/sessions/:id` | Access vigente y sesión propia | `204` tras revocar la sesión elegida; si es la actual, web expira ambas cookies. |

Web usa cookies host-only `__Host-agenda_access` y
`__Host-agenda_refresh` con `HttpOnly`, `Secure`, `SameSite=Strict` y
`Path=/`. Los POST requieren origen aprobado y `X-Agenda-CSRF` calculado
para la sesión. El token se deriva por HMAC-SHA-256 de un propósito y del ID
de sesión, se compara en tiempo constante y no sustituye la validación en
PostgreSQL. Móvil usa `Authorization: Bearer <refresh>`, sin cookies ni
señales de navegador. Los tokens se devuelven al móvil solo tras el commit.
Las respuestas llevan `Cache-Control: no-store`.

La lista y el cierre remoto usan la cookie de access en web o
`Authorization: Bearer <access>` en móvil. La lista revela únicamente
identificador, nombre descriptivo y última actividad de sesiones activas
pertenecientes a la cuenta autenticada. En web, `DELETE` exige el token
CSRF ligado a la sesión que autoriza la operación. El servidor bloquea la
cuenta y las sesiones necesarias, revalida el access después de las esperas
y limita la revocación a la cuenta autenticada. Un ID válido que no
corresponde a una sesión propia revocable devuelve `404` vacío; un ID
malformado devuelve `400`. Revocar la sesión actual hace que el cliente
limpie su estado local autorizado.

La renovación bloquea refresh y sesión, valida la credencial y conserva el
vencimiento absoluto de la familia. Comprueba la protección de escritura
antes y después de rotar; si se pierde, revierte la transacción y responde
`503`. La dependencia de protección debe comprobar evidencia durable
vigente y conservar durante la transacción los bloqueos necesarios para que
la protección no pueda perderse entre comprobación y commit. El callback
sintético de pruebas no demuestra esa garantía operativa ni autoriza su uso
en producción.

La reutilización de un refresh consumido revoca la sesión aun si la protección
de escritura ordinaria no está disponible. Logout también permite esta
contención y confirma la revocación antes de responder. La sincronización y
purga offline del cliente requieren la implementación móvil correspondiente.

Errores genéricos vacíos: `400` cuerpo o query inválidos, `401` credencial
ausente, vencida, revocada o reutilizada, `403` origen, canal o CSRF
rechazados, `413` tamaño excesivo, `415` formato no admitido y `503`
dependencia indisponible. Un refresh de resultado incierto no se reintenta
automáticamente sin verificar el estado; el cliente coordina single-flight.

## Verificación local parcial

La auditoría local registra emisión, reemplazo, cierre, revocación remota,
reutilización de refresh y revocación de cuenta en la misma transacción que
el cambio. Registra el actor solo cuando está autenticado; un refresh
reutilizado no identifica por sí mismo a su actor. No registra credenciales.
La política aprobada es de 365 días; su aplicación operativa, eliminación y
excepciones legales aún no están implementadas.

Si falla la escritura de auditoría, la transacción revierte y no confirma la
revocación. La sesión anterior puede seguir siendo válida: todavía no existe
un control global demostrado que bloquee su acceso ante esa falla. Esto es
una limitación de seguridad pendiente antes del despliegue. La indisponibilidad
del control RPO por sí sola no impide una revocación de seguridad.

En PostgreSQL 18.7 sintético y Node 24.22.3 se aplicaron 18 migraciones y
pasaron 43 pruebas de ocho suites de sesiones y LOGIN, incluidas fallas de
auditoría, rollback y concurrencia de reutilización de refresh. Esta evidencia
no demuestra disponibilidad del control global ni preparación de producción.

Sobre la base `fb69ab1` con este cambio, Node 24.22.3 y PostgreSQL 18.7
sintético en loopback, se aplicaron 17 migraciones y pasaron cuatro suites de
sesiones y LOGIN, 18 pruebas. Pasaron TypeScript y ESLint dirigidos.
La protección RPO se simuló; recuperación operativa, dispositivos, cobertura
de módulo y CI no se verificaron.

La extensión de lista y cierre remoto se verificó sobre la base `6453050`
más el diff local con el mismo entorno sintético: 17 migraciones y cinco
suites de sesiones, LOGIN y recuperación, 25 pruebas PASS. TypeScript,
ESLint y Prettier dirigidos pasaron. La prueba de concurrencia mantiene
bloqueada la sesión destino y comprueba que, si el access del actor vence
durante la espera, la revocación no ocurre. Cobertura global y CI no
ejecutados.

La verificación independiente del 8 de diciembre de 2026 aplicó las 17
migraciones y ejecutó las suites de transporte de sesiones, renovación y
recuperación: 14 pruebas PASS con Node 24.22.3 y PostgreSQL 18.7 sintético.
Typecheck, ESLint y Prettier dirigidos y `git diff --check` pasaron. La primera
invocación de Prisma desde la raíz no localizó el esquema; desde
`apps/backend` con la configuración correspondiente pasó. La revisión de
seguridad mantiene pendiente demostrar que el control RPO real conserva los
bloqueos necesarios hasta el commit.


La revocación HTTP por logout, reutilización de refresh o cierre remoto confirma
primero una intención durable por sesión bajo bloqueo. Mientras exista, se
rechazan acceso, refresh y emisión CSRF y la sesión queda excluida de la lista
y del límite de sesiones activas. La emisión y sustitución se serializan bajo
el bloqueo de cuenta; una sesión contenida no puede seleccionarse para
sustitución. La entrada pública `rotateSessionTokens` también confirma la
contención de un replay en su propia transacción antes de intentar auditarlo.
La primitiva transaccional usada por HTTP rechaza un replay inesperado.

Una segunda transacción revoca, audita y consume la intención; la reconciliación
por SID es idempotente y existe una operación interna acotada para reintentar
pendientes. Un fallo de auditoría devuelve error y conserva la contención. La
operación por lotes aún requiere integración y supervisión operativa; no existe
un proceso automático demostrado. El lote acepta entre 1 y 100 sesiones y
devuelve conteos agregados de seleccionadas, procesadas y fallidas. Cada fallo
individual conserva su intención y no impide procesar las demás seleccionadas;
un fallo de selección aborta el lote. Procesada incluye una intención ya
consumida por otra ejecución concurrente. Un fallo persistente puede ocupar un
lugar en lotes posteriores; no se garantiza progreso de pendientes fuera del
límite sin supervisión y resolución del fallo. Si falla la escritura inicial de contención,
no se puede garantizar el bloqueo: requiere una autoridad durable independiente
o bloqueo operativo de autenticación hasta resolver el incidente. La sustitución
de quinta sesión y los cambios de credenciales conservan su transacción previa.

Verificación dirigida sobre el diff local: 19 migraciones aplicadas y 23 pruebas
PASS en cuatro suites de sesiones, auditoría, reloj y HTTP, con PostgreSQL 18.7
sintético. Incluye fallo de auditoría en replay directo, rechazo de credenciales,
límite concurrente de cinco sesiones y reconciliación concurrente idempotente.
No demuestra disponibilidad de la autoridad independiente, proceso automático,
cobertura del módulo ni preparación de producción.

## Integración experimental del cierre de sesión

El ensamblado HTTP acepta una dependencia explícita `ExperimentalSupervisedClosure` para `DELETE /sessions/:id`. Si no se configura o la autoridad no confirma el resultado, responde `503` sin recurrir a contención local. El cierre propio confirmado responde `204` y, en web, expira ambas cookies; exige CSRF y access vigentes y registra `LOGOUT` con actor y destino idénticos. Una sesión ajena o no revocable responde `404`. La autoridad revalida actor y propietario antes de confirmar y verifica la operación y el vínculo del token después del cierre propio. Un reintento con el token revocado recibe `401`; no se garantiza idempotencia entre peticiones HTTP. Un `503` puede representar un resultado indeterminado y no confirma que la revocación haya fallado; el cliente no debe reintentar automáticamente.

Esto es una integración experimental parcial, no una garantía global: la composición supervisada no cubre logout, reutilización de refresh, rotación ni las demás rutas y consumidores. Las rutas lifecycle existentes siguen usando contención y protección local, sin una barrera de admisión compartida demostrada; su descripción anterior no acredita protección independiente ante caída de PostgreSQL. La puesta en producción requiere integrar y verificar el control común, antirollback y los demás gates pendientes.

### Consumidores experimentales de LOGIN y recuperaci�n

La finalizaci�n de LOGIN y la inicializaci�n, consulta y reautenticaci�n de c�digos de recuperaci�n requieren `ExperimentalJournalOptions` asociado al mismo cliente Prisma. El guard abre la �nica transacci�n, verifica el diario y la generaci�n antes de bloquear la cuenta y la sesi�n; la ausencia de autoridad, un diario pendiente o un resultado indeterminado rechazan la operaci�n. Los adaptadores HTTP de recuperaci�n responden 503 ante esa indisponibilidad. Esto es una integraci�n experimental parcial y no demuestra una barrera global ni antirollback.

`createSessionHttpApp` usa un solo diario para los routers de recuperación,
ciclo de vida y gestión de sesiones. La configuración principal es
`journal`; si se omite, se usa `recovery.journal` y, si también se omite,
`lifecycle.journal`. Si se especifica en varios niveles, deben referirse al
mismo objeto de configuración. El ensamblado rechaza autoridades distintas al
construir la aplicación. Sin diario, las operaciones protegidas siguen
rechazándose.
