# Agenda Virtual · Peticiones del frontend para Ari

Referencia consolidada de W02 · 28 de diciembre de 2026 · Código local `cbab286`. Los ejemplos usan datos ficticios. El documento reúne los contratos de la interfaz web y los resultados de las pruebas. No contiene credenciales de la demo.

## Índice

1. [Contrato HTTP y ejemplos](#general)
2. [Acceso, perfil y configuración](#acceso)
3. [Agenda y citas](#agenda)
4. [Equipo, solicitudes, avisos y recordatorios](#equipo)
5. [Ari, conversaciones y voz](#ari)
6. [Resultados de verificación](#pruebas)

## Uso como referencia para entrenar a Ari

Distingue tres elementos en cada caso de entrenamiento.

- **Intención de la persona.** Conserva lo expresado. «El viernes» sin hora puede ser una cita de fecha única. No inventes una hora, dirección, identificador ni permiso.
- **Datos de la aplicación.** El cliente aporta sesión, identificadores y versiones vigentes. La aplicación resuelve las fechas relativas con el contexto adecuado. Los ejemplos muestran el formato. Los UUID, identificadores de sesión, códigos, claves y tokens de ejemplo no sirven para ejecutar acciones.
- **Acción autorizada.** Una propuesta de Ari requiere revisión. El servidor valida el acceso y las confirmaciones. En una cita compartida, un asistente propone el cambio y el propietario decide. Solo se comunica el éxito después de que el servidor lo confirme.

| Ejemplo sintético | Intención | Flujo de la web |
| --- | --- | --- |
| «Agenda una visita el 16 de abril de 2027 a las diez de la mañana para revisar el presupuesto. Aún no sé la dirección». | Crear con hora, sin dirección | Revisar título, descripción, inicio y zona. El formulario de alta usa `POST /api/v1/appointments/`. |
| «Anota la entrega del 16 de abril de 2027 sin hora para entregar el presupuesto». | Crear solo con fecha | Usar `DATE_ONLY` y `startDate` en `POST /api/v1/appointments/civil`. |
| «Pide al dueño que mueva la reunión al viernes a las diez». | Solicitar un cambio como asistente | Resolver la cita y la fecha. Aclarar ambigüedades. Enviar la propuesta por `POST /api/v1/change-requests/` tras su revisión. La cita continúa sin cambios hasta la aprobación. |

Estas frases ilustran cómo etiquetar intenciones. El inventario de rutas web es más amplio que las órdenes que el modelo reconoce. El flujo conversacional real comienza en [Texto y voz](#ari). Las respuestas esquemáticas como `{id,version}` indican campos y no son JSON literal. Para preparar datos de entrenamiento evita registrar secretos, fotos, audio o citas reales.


<a id="general"></a>

## 1. Contrato HTTP y ejemplos

Elige una sección para ver sus métodos, rutas, datos de entrada, respuestas y errores. Se incluyen las acciones disponibles según la sesión, los permisos y las funciones habilitadas en la demo local.

| Sección | Qué permite hacer |
| --- | --- |
| [Acceso y configuración](#acceso) | Registro, verificación de correo, inicio de sesión y dispositivo, recuperación, sesiones, perfil con usuario y foto, apariencia y colores. |
| [Agenda](#agenda) | Consultar fechas y detalles, crear y editar citas con o sin hora, completar, cancelar, borrar, compartir, asignar responsables, comentar, consultar historial y preparar repeticiones sin hora. |
| [Equipo y avisos](#equipo) | Invitar, aceptar o revocar vínculos, consultar agendas compartidas, crear por delegación, confirmar asignaciones, proponer y resolver cambios, consultar el buzón y gestionar recordatorios. |
| [Ari](#ari) | Conversación, historial, propuestas revisables, dictado y confirmación cuando están habilitados texto y voz. El micrófono requiere permiso. |

### Cómo leer las peticiones

Usar HTTPS y el mismo origen que sirve la web. En la demo es `https://127.0.0.1:5175`. Las rutas ya incluyen `/api/v1`. Conservar la barra final indicada. Reemplazar `:id` o `{id}` por el identificador autorizado y codificar cada segmento. Los corchetes indican un tramo opcional. Para paginar usar el valor devuelto por el servidor mientras `nextCursor` tenga valor. Los ejemplos son ficticios. Las listas de campos sin comillas describen la forma del objeto, no son cuerpos literales.

- El cliente usa `credentials: "same-origin"`, `cache: "no-store"`, `redirect: "error"` y `Accept: application/json`. GET se envía sin cuerpo. POST JSON incluye `Content-Type: application/json`, `X-Agenda-CSRF: 1` y el origen que genera el navegador. Para audio se envían bytes con `Content-Type: audio/wav`.
- El navegador administra `__Host-agenda_access`, `__Host-agenda_refresh` y `__Host-agenda_verified` según corresponda. Son cookies protegidas. No se copia su valor a JavaScript ni se envía Bearer. La cookie de tema `__Host-agenda-theme` solo controla la apariencia.
- El cliente agrega `X-Agenda-Remember: 1` al POST de `/api/v1/auth/login`, `/api/v1/auth/login/verify` y `/api/v1/auth/email/verify`. La demo muestra códigos localmente. El envío real a terceros no se comprobó.
- Para una operación con `requestKey`, generar un UUID nuevo por intención. Ante resultado incierto conservar la misma clave y el mismo cuerpo. Las versiones, revisiones, códigos y tokens de confirmación deben proceder del flujo vigente.

### Ejemplo de alta con hora

La persona indica título, descripción y día con hora de inicio. El formulario completa calendario, zona, modalidad, prioridad y visibilidad. Para una cita presencial puede dejar pendientes el lugar, la dirección y la hora de fin. La cookie en este ejemplo representa la que adjunta el navegador.

```http
POST /api/v1/appointments/ HTTP/1.1
Host: 127.0.0.1:5175
Origin: https://127.0.0.1:5175
Accept: application/json
Content-Type: application/json
X-Agenda-CSRF: 1
Cookie: __Host-agenda_access=<sesión>

{
  "requestKey": "00000000-0000-4000-8000-000000000001",
  "calendarId": "00000000-0000-4000-8000-000000000002",
  "title": "Visita",
  "reason": "Revisar el presupuesto",
  "place": "",
  "modality": "IN_PERSON",
  "meetingLink": null,
  "phoneNumber": null,
  "priority": "NORMAL",
  "visibility": "PRIVATE",
  "timeZone": "America/Mexico_City",
  "startsAt": "2027-04-16T10:00:00-06:00"
}
```

Éxito con 201 y un cuerpo como `{"id":"00000000-0000-4000-8000-000000000003"}`. Para indicar solo el día usar `POST /api/v1/appointments/civil` con los mismos encabezados y este cuerpo.

```json
{
  "requestKey": "00000000-0000-4000-8000-000000000004",
  "calendarId": "00000000-0000-4000-8000-000000000002",
  "type": "DATE_ONLY",
  "startDate": "2027-04-16",
  "title": "Entrega",
  "reason": "Entregar el presupuesto",
  "place": "",
  "modality": "IN_PERSON",
  "priority": "NORMAL",
  "visibility": "PRIVATE"
}
```

Para cambiar la fecha u hora de una cita compartida con hora, el asistente envía `patch.schedule` a `POST /api/v1/change-requests/`. La cita conserva su horario hasta que el propietario aprueba con un código vigente. Si el horario se cruza con otra cita, la versión cambió o el vínculo fue revocado, la aprobación se bloquea. Al aprobar, se cancelan los recordatorios pendientes y los responsables deben confirmar de nuevo. Ver [solicitudes y aprobación](#equipo).

### Precarga, sesión y caché

La primera entrada prepara las secciones y sus lecturas iniciales. La pantalla se mantiene al menos dos segundos y la espera de lecturas secundarias tiene un límite de 15 segundos. Los detalles y páginas adicionales se piden al abrirlos. Al recargar se prioriza la vista activa. Cambiar entre secciones preparadas conserva su estado.

```http
GET /api/v1/auth/sessions HTTP/1.1
Host: 127.0.0.1:5175
Accept: application/json
X-Agenda-Cache: 1
Cookie: __Host-agenda_access=<sesión>
```

El cliente usa `currentSessionId` y trata `calendarKey` como secreto. La clave de cifrado permanece en memoria. Para las páginas propias de `POST /api/v1/appointments/list`, `POST /api/v1/appointment-search/` y `GET /api/v1/appointments/civil/range/:start/:end[/:cursor]` se añaden estos encabezados cuando hay contexto de caché.

```http
X-Agenda-Session: <currentSessionId>
X-Agenda-Revision: <valor opaco de la última respuesta para esta consulta>
```

Omitir la revisión si falta la copia. El servidor comprueba sesión, acceso y contenido antes de autorizar la reutilización. Cuando coincide, GET devuelve 304 y POST 204 sin cuerpo. Con cambios devuelve 200 con datos y revisión nueva. El detalle con hora usa por separado `If-None-Match` con el `ETag` recibido. IndexedDB conserva hasta 32 páginas cifradas con AES-GCM, reutilizables hasta 24 horas por cuenta y sesión. Al salir se purgan. Sin revalidación en línea no se muestran copias privadas. Si falla el almacenamiento se consulta al servidor.

### Errores comunes

400 indica formato o datos inválidos. Ante 401 las lecturas con sesión pueden renovar una vez y repetir la consulta. 403 indica acceso denegado y 404 puede ocultar un recurso inaccesible. Ante 409 revisar el conflicto o la confirmación requerida. Ante 412 volver a leer la versión antes de decidir. 413 indica tamaño excesivo, 415 formato de medio incorrecto, 429 límite de intentos y 503 servicio o escritura temporalmente indisponible. No repetir automáticamente modificaciones.

<a id="acceso"></a>

## 2. Acceso, perfil y configuración

Inventario de llamadas de autenticación, registro, recuperación, sesiones, perfil y colores presentes en `apps/web/src` y rutas correspondientes del backend. Los ejemplos son ficticios. Los cuerpos se envían como JSON; `{}` indica objeto vacío. No hay query parameters en estas operaciones.

### Transporte común

`post()` y `getWithSession()` usan `fetch` con `credentials: "same-origin"`, `cache: "no-store"`, `redirect: "error"` y `Accept: application/json`. Cada POST con cuerpo agrega `Content-Type: application/json` y `X-Agenda-CSRF: 1`; las rutas web validan origen/CSRF mediante `protectAuthRequest`. Las llamadas de login, login/verify y email/verify agregan `X-Agenda-Remember: 1`. La sesión web viaja en cookies `HttpOnly`, `Secure`, `SameSite=Strict`; no se manda token en JSON ni Authorization. GET no agrega CSRF. `getWithSession` ante 401 hace un único refresh compartido y repite solo la lectura; no repite mutaciones. `postColorChange` usa el mismo origen, JSON, CSRF y `keepalive: true`.

Las rutas de auth se montan bajo `/api/v1/auth` (`application-http.ts`). POST está protegido contra origen/CSRF. JSON inválido o esquema estricto inválido produce 400; límite/cuerpo excesivo puede producir 413 y fallos de servicio 503, salvo respuestas específicas indicadas. No se documentan encabezados de respuesta no consumidos por el cliente.

### Inicio de sesión y registro

| Método y ruta | Propósito y requisitos | JSON enviado (ejemplo ficticio válido) | Éxito y errores observados |
|---|---|---|---|
| POST `/api/v1/auth/login` | Iniciar autenticación; email válido, contraseña aceptada por la política de entrada. `selectedSessionId` opcional UUID para elegir entre sesiones. Sin sesión previa requerida. | `{"email":"ana.ejemplo@example.test","password":"Clave-ficticia-2026!"}` | 204 completa sesión y cookies; 202 devuelve `{challengeId,attemptToken}` para código; 409 devuelve `status:"selection-required"` y sesiones al requerir selección. 400 cuerpo inválido; 401 selección no autorizada; 503 servicio/IP no disponible. |
| POST `/api/v1/auth/login/verify` | Completar desafío. Requiere `challengeId` UUID, `attemptToken` opaco (43 caracteres base64url con último carácter permitido por patrón), código de 8 chars `A-H,J-N,P-Z,2-9`; `selectedSessionId` UUID opcional. | `{"challengeId":"11111111-1111-4111-8111-111111111111","attemptToken":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","code":"ABCD2345"}` | 204 sesión completada; 409 selección requerida; 400 esquema/código inválido; 401 prueba/challenge no autorizado o inválido; 503 fallo del servicio. |
| POST `/api/v1/auth/login/resend` | Solicitar reenvío del código; desafío y prueba de intento más UUID `requestId`. | `{"challengeId":"11111111-1111-4111-8111-111111111111","attemptToken":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","requestId":"22222222-2222-4222-8222-222222222222"}` | 202 solicitud recibida; 400 esquema inválido; 503 fallo del servicio. |
| POST `/api/v1/auth/register` | Solicitar código de alta para email válido. | `{"email":"ana.ejemplo@example.test"}` | 202; 400 email/cuerpo inválido; 503 servicio, IP o cuerpo no procesable. |
| POST `/api/v1/auth/email/resend` | Pedir otro código de alta para email válido. | `{"email":"ana.ejemplo@example.test"}` | 202; 400 inválido; 503 indisponibilidad. |
| POST `/api/v1/auth/email/verify` | Verificar registro: email, código de 8 caracteres `A-Z2-9` y contraseña válida. | `{"email":"ana.ejemplo@example.test","code":"ABCD2345","password":"Clave-ficticia-2026!"}` | 204; 400 entrada/código inválido o verificación no completada; 503 indisponibilidad. El web entrega cookie de dispositivo cuando la verificación termina correctamente y el canal lo permite. |

### Sesión y dispositivos

| Método y ruta | Propósito y requisitos | JSON/query | Éxito y errores observados |
|---|---|---|---|
| POST `/api/v1/auth/refresh` | Rotar sesión usando cookie refresh web; sesión/cookie vigentes. | `{}` | 204 y cookies rotadas; 400 cuerpo inválido; 401 cookie ausente, malformada, revocada o inválida; 503 error interno. El cliente solo considera éxito 204. |
| POST `/api/v1/auth/logout` | Revocar la sesión identificada por refresh cookie y limpiar cookies. | `{}` | 204; 400 cuerpo inválido; 401 refresh ausente/inválido; 503 error interno. |
| GET `/api/v1/auth/sessions` | Listar sesiones activas propias y `currentSessionId`. Sesión autenticada. El cliente web agrega `X-Agenda-Cache: 1`; es opcional en el contrato. | Sin cuerpo ni query. | 200 `{sessions,currentSessionId}`; cuando canal web recibe `X-Agenda-Cache: 1`, añade `calendarKey` opaco, secreto y ligado a usuario/sesión. No copiar ni registrar su valor. Sin encabezado o en otros canales no se incluye. 401 no autenticado/revalidación fallida; 503 error interno. El lector valida por sesión `id`, `deviceLabel` (string/null), `createdAt` y `lastActivityAt` strings. |
| POST `/api/v1/auth/sessions/:id/revoke` | Revocar una sesión propia; `:id` UUID. | Ejemplo ruta `/api/v1/auth/sessions/33333333-3333-4333-8333-333333333333/revoke`; `{}` | 204; revocar sesión actual también termina su sesión web y limpia cookies; 400 UUID/cuerpo inválidos; 401 no autenticado; 503 error interno. |
| POST `/api/v1/auth/sessions/revoke-others` | Revocar todas las otras sesiones del usuario. | `{}` | 204; 400 cuerpo inválido; 401 no autenticado; 503 error interno. |
| POST `/api/v1/auth/sessions/current/label` | Guardar etiqueta explícita para sesión actual. `label` string no vacío tras trim, hasta 100 chars, sin controles; o null para borrar. | `{"label":"Laptop personal"}` | 204; 400 etiqueta/cuerpo inválidos; 401 no autenticado; 503 también si no se admite autoridad de escritura RPO. |

### Recuperación, códigos y reautenticación

| Método y ruta | Propósito y requisitos | JSON/query | Éxito y errores observados |
|---|---|---|---|
| POST `/api/v1/auth/password/reset/start` | Solicitar restablecimiento por email válido. | `{"email":"ana.ejemplo@example.test"}` | 202 aceptación genérica; 400 email/cuerpo inválido; 503 servicio/IP no disponible. |
| POST `/api/v1/auth/password/reset/confirm` | Aplicar código y nueva contraseña válida a email. | `{"email":"ana.ejemplo@example.test","code":"ABCD2345","password":"Otra-clave-ficticia-2026!"}` | 204 cambio aplicado; 400 entrada inválida; 403 código/solicitud no válida; 422 contraseña comprometida; 503 indisponibilidad. La UI impone espera local de 120 s antes de volver a solicitar código; no es parámetro enviado. |
| GET `/api/v1/auth/recovery-codes/status` | Consultar si ya se inicializaron códigos; sesión autenticada. | Sin cuerpo/query. | 200 `{"initialized":false}` o true; 401 no autorizado; 503 error interno. |
| POST `/api/v1/auth/recovery-codes/initialize` | Emitir una vez diez códigos; sesión autenticada, confirmación explícita en UI. | `{}` | 201 `{"codes":["<código 1>","<código 2>","<código 3>","<código 4>","<código 5>","<código 6>","<código 7>","<código 8>","<código 9>","<código 10>"]}` con 10 valores opacos distintos; 400 cuerpo no vacío/inválido; 401 no autorizado; 409 ya emitidos; 503 error interno. |
| POST `/api/v1/auth/reauth/start` | Comenzar reautenticación con contraseña actual y UUID idempotente `requestId`; sesión autenticada. Ruta condicional a servicio `reauth`. | `{"password":"Clave-ficticia-2026!","requestId":"44444444-4444-4444-8444-444444444444"}` | 202 `challengeId`; 400 inválido; 401 sesión/contraseña rechazada; 409 desafío expirado; 404 si ruta no montada; 503 servicio/IP. |
| POST `/api/v1/auth/reauth/resend` | Reenviar código: `challengeId` UUID y UUID idempotente `requestId`. Ruta condicional. | `{"challengeId":"55555555-5555-4555-8555-555555555555","requestId":"66666666-6666-4666-8666-666666666666"}` | 202; 400 inválido; 404 si no montada; 503 servicio/IP. UI aplica espera de 120 s. |
| POST `/api/v1/auth/reauth/verify` | Verificar código contra desafío autenticado. | `{"challengeId":"55555555-5555-4555-8555-555555555555","code":"ABCD2345"}` | 200 `{"proof":"…"}`; 400 entrada inválida; 401 no autorizado; 404 si no montada; 503 error interno. |
| POST `/api/v1/auth/recovery-codes/regenerate` | Consumir prueba de reautenticación para emitir diez códigos nuevos; sesión autenticada. Ruta condicional a servicio `reauth`. | `{"proof":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}` | 200 `{"codes":["<código 1>","<código 2>","<código 3>","<código 4>","<código 5>","<código 6>","<código 7>","<código 8>","<código 9>","<código 10>"]}`; 400 prueba inválida; 401 no autorizado; 404 si no montada; 503 error interno. |

### Perfil y colores de citas

| Método y ruta | Propósito y requisitos | JSON/query | Éxito y errores observados |
|---|---|---|---|
| GET `/api/v1/profile/` | Leer perfil web autenticado. Respuesta usada: `sessionId`, `version`, `username` y `photo` (string/null). | Sin cuerpo/query. | 200; UI también trata 401/403 como pérdida de autorización; 503/otros fallos muestran error. Disponible solo en canal web. |
| POST `/api/v1/profile/update` | Actualizar perfil con control optimista. UUID `sessionId` debe ser sesión actual; `version` entero 0–2147483646; `username` 3–24 chars, inicia letra y sigue letras/números/`_` (backend trim y minúsculas); `photo` opcional base64 o null, imagen WebP validada por backend. | `{"sessionId":"77777777-7777-4777-8777-777777777777","version":0,"username":"ana_demo"}` | 204; 400 formato inválido; 401/403 no autorizado; 409 nombre ocupado; 412 perfil obsoleto; 503 error de servicio/autoridad. |
| GET `/api/v1/appointment-colors/` | Leer preferencias visuales de la sesión autenticada. | Sin cuerpo/query. | 200 `{sessionId,colors:[…]}`. Grupo/cita/color usa `{target,color}`; `target` puede ser grupo `timed/shared/civil/urgent`, UUID de cita propia o `visual-accent`, con color `#RRGGBB`. `visual-wash` usa `{target:"visual-wash",wash}` con entero 0–12. 401 no autorizado; 503 fallo interno. |
| POST `/api/v1/appointment-colors/update` | Cambiar color de grupo/cita, color de acento, intensidad de `visual-wash`, borrar una preferencia, o reiniciar preferencias. El `sessionId` debe coincidir con sesión autenticada. | Color grupo: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"timed","color":"#336699"}`; acento: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"visual-accent","color":"#336699"}`; lavado: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"visual-wash","wash":6}`; borrar: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"timed","color":null}`; reiniciar: `{"sessionId":"77777777-7777-4777-8777-777777777777","reset":true}` | 204; 400 cuerpo inválido, hex distinto de `#` más seis dígitos, `wash` fuera de 0–12/no entero o combinación de campos inválida; 401 sesión no autorizada; 404 UUID sin cita propia vigente; 503 error interno/autoridad. `target` de grupo es `timed`, `shared`, `civil` o `urgent`; `visual-accent` acepta `color`; `visual-wash` acepta únicamente `wash`; wash se devuelve como entero 0–12. |

### Fuentes de implementación

Cliente: `apps/web/src/http.ts`, `AgendaApp.tsx`, `Registration.tsx`, `PasswordReset.tsx`, `RecoveryCodes.tsx`, `RegenerateRecoveryCodes.tsx`, `SessionManager.tsx`, `UserProfile.tsx`, `appointment-colors.ts`. Backend y montaje: `apps/backend/src/application-http.ts`, `login-http.ts`, `registration-router.ts`, `session-http.ts`, `recovery-http.ts`, `user-profile.ts`, `appointment-colors.ts`, con frontera común en `auth-http-boundary.ts`.

<a id="agenda"></a>

## 3. Agenda y citas

Los ejemplos usan datos ficticios. El servidor comprueba el acceso a cada cita. Consulta los [encabezados comunes y el flujo de caché](#general). Cuando se requiere `requestKey`, conserva la clave y el cuerpo ante un resultado incierto.

### Calendario con hora y cita

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `POST /api/v1/appointments/list` | Carga base/recarga de citas propias: `{"limit":25}`; página siguiente agrega `"cursor":"00000000-0000-4000-8000-000000000001"`. | `200 {calendarId,items,nextCursor}`; `400/401/404/503`. |
| `GET /api/v1/appointments/mine` | Resolver el calendario del titular para operaciones de agenda. Sin query ni cuerpo. | `200 {calendarId,ownerId}`; `401/404/503`. |
| `POST /api/v1/appointment-search/` | Consulta del rango visible: `{"type":"TIMED","rangeStart":"2027-01-12T00:00:00.000Z","rangeEnd":"2027-01-13T00:00:00.000Z"}`; página siguiente añade `"cursor":"00000000-0000-4000-8000-000000000001"`. | `200 {items,nextCursor}`; filas contienen datos resumidos y estados; `400/401/403/503`. |
| `GET /api/v1/appointments/:id` | Carga de detalle desde una fila del calendario. Sin query ni cuerpo. | `200` detalle y versión; `400/401/404/503`. |
| `POST /api/v1/appointments/` | Crear desde acción de calendario: `{"requestKey":"00000000-0000-4000-8000-000000000001","calendarId":"00000000-0000-4000-8000-000000000002","title":"Consulta","reason":"Seguimiento","place":"","modality":"VIRTUAL","meetingLink":"https://example.invalid/sala","phoneNumber":null,"priority":"NORMAL","visibility":"PRIVATE","timeZone":"America/Mexico_City","startsAt":"2027-01-12T10:00:00-06:00","endsAt":"2027-01-12T10:30:00-06:00","categoryIds":[]}`. `address` y `endsAt` pueden omitirse; modalidad personalizada usa `customModalityId`. Lugar y dirección son opcionales según el cambio W02. | `201 {id}`; replay idempotente `200 {id}`; `400/401/404/409/503`. Un solapamiento responde `409 {code:"OVERLAP_CONFIRMATION_REQUIRED",confirmationToken}` y requiere confirmar el caso mostrado. |
| `POST /api/v1/appointments/:id/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000003","baseVersion":3,"discardReminders":true,"title":"Consulta actualizada","reason":"Seguimiento","place":"","modality":"VIRTUAL","meetingLink":"https://example.invalid/sala","phoneNumber":null,"priority":"NORMAL","visibility":"PRIVATE","timeZone":"America/Mexico_City","startsAt":"2027-01-12T10:00:00-06:00","endsAt":"2027-01-12T10:30:00-06:00"}`. Dirección y fin opcionales; `customModalityId` solo para `CUSTOM`. | `200 {version}`; `409` puede devolver `OVERLAP_CONFIRMATION_REQUIRED`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/cancel` | `{"requestKey":"00000000-0000-4000-8000-000000000004","baseVersion":3,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/complete` | Mismo cuerpo de cancelación con una clave nueva. | `200 {version,completionRevision}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/deletion-preview` | Vista de impacto antes del borrado. Sin cuerpo. | `200 {version,assignments,impactToken}`; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/delete` | `{"requestKey":"00000000-0000-4000-8000-000000000005","baseVersion":3,"confirmed":true,"impactToken":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}` | `200 {version}`; `409` puede requerir token de solapamiento; `400/401/404/412/503`. |

La agenda no ofrece en este modo la papelera de citas con hora. El borrado desde detalle deja disponible restaurar esa cita mediante `POST /api/v1/appointments/:id/restore` con `{"requestKey":"00000000-0000-4000-8000-000000000021","baseVersion":4,"confirmed":true}`; responde `200 {version}` o `400/401/404/409/412/503`.

### Citas civiles sin hora

El calendario consulta fechas civiles con fin exclusivo. Los dos tipos son `DATE_ONLY` (fecha puntual) y `ALL_DAY` (intervalo con fin exclusivo y `busy`). Las citas civiles tienen prioridad, modalidad, visibilidad, categorías y versión igual que el detalle con hora; no usan `timeZone`, `startsAt` ni `endsAt`.

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `GET /api/v1/appointments/civil/range/:start/:end[/:cursor]` | Rango visible `YYYY-MM-DD` a `YYYY-MM-DD`, fin exclusivo; cursor UUID opcional en ruta. | `200 {items,nextCursor}`; `400/401/403/503`. |
| `GET /api/v1/appointments/civil/:id` | Cargar detalle civil y comprobar versión vigente. | `200` detalle incluye `type`, fechas, visibilidad, recurrencia y versión; `400/401/404/503`. |
| `POST /api/v1/appointments/civil` | Creación: `{"requestKey":"00000000-0000-4000-8000-000000000006","calendarId":"00000000-0000-4000-8000-000000000002","type":"DATE_ONLY","startDate":"2027-01-12","title":"Entrega","reason":"Límite","place":"","modality":"IN_PERSON","priority":"NORMAL","visibility":"PRIVATE","categoryIds":[]}`. Para `ALL_DAY` se envía además `endDate` y `busy`; modalidad virtual/teléfono/personalizada envía su campo correspondiente. | `201 {id}`; replay `200 {id}`; `400/401/404/409/503`. |
| `POST /api/v1/appointments/civil/:id/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000007","baseVersion":2,"title":"Entrega actualizada","reason":"Límite","place":"","modality":"IN_PERSON","priority":"NORMAL","categoryIds":[],"confirmed":true}`. Dirección, contacto y `customModalityId` aplican según modalidad. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/dates` | `{"requestKey":"00000000-0000-4000-8000-000000000008","baseVersion":2,"confirmed":true,"type":"ALL_DAY","startDate":"2027-01-12","endDate":"2027-01-14","busy":true}`. Para `DATE_ONLY` omite `endDate` y `busy`. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/cancel` | `{"requestKey":"00000000-0000-4000-8000-000000000009","baseVersion":2,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/complete` | Igual forma que cancelar, con clave nueva. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/delete` | Igual forma que cancelar, con clave nueva. | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/civil/:id/completion` | Historial de finalización mostrado junto a revisiones. | `200 {completion:null o {actorId,version,completedAt}}`; `400/401/404/503`. |
| `POST /api/v1/appointments/civil/:id/share` | `{"requestKey":"00000000-0000-4000-8000-000000000010","baseVersion":2,"viewers":[{"linkId":"00000000-0000-4000-8000-000000000011","revision":1}],"confirmed":true}`. El formulario envía `viewers` solo si se seleccionó audiencia; omite la propiedad para la opción de audiencia completa. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/privatize` | `{"requestKey":"00000000-0000-4000-8000-000000000012","baseVersion":2,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |

Los selectores consultan los catálogos activos con GET sin cuerpo. Todas las rutas devuelven `200 {items,nextCursor}`. Usar hasta diez identificadores activos en `categoryIds` y seleccionar `customModalityId` para la modalidad personalizada.

| Ruta | Uso |
|---|---|
| `GET /api/v1/categories/` y `GET /api/v1/categories/page/:cursor` | Categorías propias. |
| `GET /api/v1/categories/owner/:ownerId[/page/:cursor]` | Categorías al crear por delegación. |
| `GET /api/v1/custom-modalities/me[/page/:cursor]` | Modalidades propias. |
| `GET /api/v1/custom-modalities/:ownerId[/page/:cursor]` | Modalidades de la agenda vinculada. |

Modalidades base `IN_PERSON`, `VIRTUAL`, `PHONE` y `CUSTOM`. Prioridad `LOW`, `NORMAL`, `HIGH` o `URGENT`.

Los colores de calendario son preferencias de presentación. `GET /api/v1/appointment-colors/` devuelve `{sessionId,colors:[{target,color}]}`. `POST /api/v1/appointment-colors/update` acepta `{"sessionId":"00000000-0000-4000-8000-000000000022","target":"civil","color":"#336699"}`; para quitar un color usa `color:null` y para reiniciar `{"sessionId":"00000000-0000-4000-8000-000000000022","reset":true}`. Éxito `204`; errores `400/401/404/503`.

### Visibilidad, responsables, comentarios e historial

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `POST /api/v1/appointments/:id/share` | `{"requestKey":"00000000-0000-4000-8000-000000000013","baseVersion":3,"viewers":[{"linkId":"00000000-0000-4000-8000-000000000011","revision":1}],"confirmed":true}`; omite `viewers` para compartir con toda la audiencia elegible. | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/privatization-preview` | Preparar impacto de privatización; sin JSON. | `200 {version,impactToken,...}`; `400/401/403/404/409/503`. |
| `POST /api/v1/appointments/:id/privatize` | `{"requestKey":"00000000-0000-4000-8000-000000000014","baseVersion":3,"impactToken":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","confirmed":true}`; el valor ilustrativo se reemplaza por el token exacto del preview vigente. | `200 {version}`; `409` puede ser `IMPACT_CHANGED`, `STATE_CONFLICT` o `IDEMPOTENCY_CONFLICT`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/assign` | `{"requestKey":"00000000-0000-4000-8000-000000000015","baseVersion":3,"assigneeId":"00000000-0000-4000-8000-000000000011"}` | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/assignments[/page/:cursor]` | Panel de responsables del propietario; cursor UUID opcional en ruta. | `200 {items,nextCursor}`; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/assignments/:assignmentId/remove` | `{"requestKey":"00000000-0000-4000-8000-000000000016","baseVersion":3,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/comments[/page/:cursor]` | Comentarios del detalle, cursor UUID opcional. | `200 {items,nextCursor}` con autor, texto, versión y fechas; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/comments` | `{"requestKey":"00000000-0000-4000-8000-000000000017","appointmentVersion":3,"text":"Nota ficticia"}` | `201 {id,version}`; replay `200`; `400/401/404/409/412/503`, incluido `COMMENT_UNAVAILABLE`. |
| `POST /api/v1/appointments/:id/comments/:commentId/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000018","appointmentVersion":3,"commentVersion":1,"text":"Nota corregida"}` | `200 {id,version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/comments/:commentId/delete` | `{"requestKey":"00000000-0000-4000-8000-000000000019","appointmentVersion":3,"commentVersion":1,"confirmed":true}` | `200 {id,version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/revisions[/page/:cursor]` | Historial de revisiones de cita con hora; cursor entero de versión en ruta. Civil usa `GET /api/v1/appointments/civil/:id/revisions[/page/:cursor]`. | `200 {items,nextCursor}`; `400/401/404/503`. |
| `GET /api/v1/appointments/:id/historical-corrections` | Preparar formulario de corrección de cita pasada/completada. | `200` revisión histórica y versión actual; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/historical-corrections` | `{"requestKey":"00000000-0000-4000-8000-000000000020","baseVersion":3,"baseHistoricalRevision":1,"title":"Título corregido","reason":"Motivo actualizado","place":"","justification":"Corrección factual","confirmed":true}` | `200 {historicalRevision}`; `400/401/404/409/412/503`. El formulario web de corrección está montado para citas con hora. |
| `GET /api/v1/appointments/:id/historical-corrections/history[/page/:cursor]` | Historial paginado de correcciones; cursor entero de revisión. Civil usa `GET /api/v1/appointments/civil/:id/historical-corrections/history[/page/:cursor]`. | `200 {items,nextCursor}`; `400/401/404/503`. |

### Repetición de citas sin hora

La opción «Repetir cita sin hora» permite revisar las fechas y guardar un borrador. Guardar el borrador no activa la serie.

#### POST /api/v1/appointments/civil/recurrence-preview

Enviar la regla y la ventana para consultar fechas. La respuesta 200 contiene `occurrences` con `date` y `ordinal`, y `nextOrdinal` para continuar cuando tenga valor. El intervalo debe ser un entero positivo. Se admite `DAILY`, `WEEKLY`, `MONTHLY` o `YEARLY`. Como alternativas a un número de repeticiones se admite `{"type":"NEVER"}` o `{"type":"UNTIL","date":"2032-04-01"}` en `end` de la regla.

```json
{"rule":{"startDate":"2032-03-03","frequency":"WEEKLY","interval":1,"end":{"type":"COUNT","count":3}},"window":{"start":"2032-03-03","end":"2032-04-01","nextOrdinal":0,"maxOccurrences":50,"maxScanned":1000}}
```

#### POST /api/v1/civil-series-drafts/

Guardar la plantilla de la cita y la regla revisada. Responde 201 al crear o 200 al repetir la petición, con `id` y `state` igual a `DRAFT`. El cliente maneja 400 por datos inválidos, 401 por sesión, 404 por calendario inaccesible y 409 por conflicto.

```json
{"template":{"calendarId":"00000000-0000-4000-8000-000000000002","requestKey":"00000000-0000-4000-8000-000000000024","type":"DATE_ONLY","startDate":"2032-03-03","title":"Revisión","reason":"Revisar avances","place":"","visibility":"PRIVATE","modality":"IN_PERSON","priority":"NORMAL"},"rule":{"startDate":"2032-03-03","frequency":"WEEKLY","interval":1,"end":{"type":"COUNT","count":3}}}
```

<a id="equipo"></a>

## 4. Equipo, solicitudes, avisos y recordatorios

Inventario diferencial de la interfaz web en la rama `feature/W02-UX-equipo`. Fuente revisada: componentes `apps/web/src` y routers montados por `apps/backend/src/application-http.ts`. Describe las llamadas que la UI de Equipo, agenda compartida, Solicitudes, Avisos y recordatorios sí dispara; no pretende enumerar rutas backend sin consumidor en estas vistas. IDs son UUID salvo donde se indique. Ejemplos son ficticios.

### Transporte y requisitos comunes

Las llamadas usan `getWithSession` o `post` de `apps/web/src/http.ts`: mismo origen, `credentials: same-origin`, `cache: no-store`, `redirect: error`, `Accept: application/json`. Sesión en cookie HttpOnly; no se envía token en JSON. Para POST JSON se agrega `Content-Type: application/json` y `X-Agenda-CSRF: 1`; los GET no agregan cuerpo ni ese encabezado. Tras 401, `getWithSession` intenta una sola renovación compartida mediante `POST /api/v1/auth/refresh` con `{}` y repite únicamente la lectura. Los POST de mutación no se repiten automáticamente. El backend aplica `protectAuthRequest`, comprueba sesión y alcance vigente; preflight OPTIONS sigue el método y origen web configurado. Respuestas de error sin cuerpo se anotan como tales; `503` cubre servicio/resultado no disponible según router.

### Equipo: vínculos, invitaciones y agenda compartida

| Operación (método/ruta) | Propósito, entrada y salida verificada |
|---|---|
| `GET /api/v1/assistant-links/`; `GET /api/v1/assistant-links/page/{cursor}` | Personas vinculadas para listas, filtros, destinatarios y selección de agenda. Sin query ni JSON. 200 `{items:[...],nextCursor:string o null}`; cursor opaco UUID. 400 cursor inválido, 401 sesión, 503. |
| `POST /api/v1/assistant-invitations/` | Invitar por correo. JSON `{"email":"persona@example.test"}`. El backend valida string y responde 202 genérico si acepta la solicitud; 400 inválido, 401, 503 (incluye servicio de entrega no configurado). No revela si una cuenta existe. |
| `POST /api/v1/assistant-invitations/accept` | Aceptar código recibido para la cuenta autenticada. Ejemplo `{"token":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}`; el valor debe pasar el patrón documentado. Patrón del código: `[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]`. 204 aceptado, 400 inválido, 401 sesión, 403 denegado, 503. |
| `POST /api/v1/assistant-links/{assistantId}/revoke` | Revocar vínculo como propietario autenticado. JSON `{}`. 204 revocado/ya revocado; 400 ID/cuerpo, 401, 404 vínculo no visible, 503. |
| `GET /api/v1/appointments/mine` | Obtener el identificador del titular para poder asignarse una cita. Sin parámetros ni cuerpo. Devuelve campos calendarId y ownerId. Códigos según endpoint de citas: 200, 400, 401/403, 503. |
| `POST /api/v1/appointments/{appointmentId}/assign` | Asignar responsable desde el detalle de la cita. JSON `{"assigneeId":"22222222-2222-4222-8222-222222222222","baseVersion":3,"requestKey":"33333333-3333-4333-8333-333333333333"}` (UUID, entero de versión, UUID idempotente). 200 con resultado de asignación; 400, 401, 404/409/412 conflicto de elegibilidad/versión, 503. |
| `GET /api/v1/appointments/{id}/assignments`; `GET /api/v1/appointments/{id}/assignments/page/{cursor}` | Consultar responsables, acuses y avance desde el detalle. 200 `{revision,items:[{id,assigneeId,acknowledgment,acknowledgedAt,completedAt,...}],nextCursor}`; cursor UUID; 401, errores de alcance/forma y 503. |
| `POST /api/v1/assignments/{assignmentId}/acknowledge` | Acuse del responsable. JSON `{"revision":3}`. 200 `{revision,acknowledgedAt}`; 400, 401, 404, 412 revisión, 503. |
| `POST /api/v1/assignments/{assignmentId}/complete` | Completar asignación propia. JSON `{"revision":3,"confirmed":true}`. 200 `{revision,completedAt,appointmentCompleted:boolean}`; 400, 401, 404, 412, 503. |
| `POST /api/v1/appointments/{appointmentId}/assignments/{assignmentId}/remove` | Retirar responsable desde panel de asignaciones. JSON `{"requestKey":"33333333-3333-4333-8333-333333333333","baseVersion":3,"confirmed":true}`. La UI conserva la misma clave al reintentar. 200 con versión nueva; 400/404/409/412, 503. |
| `GET /api/v1/assigned-appointments/owner/{ownerId}` (y `/page/{cursor}`) | Agenda de citas asignadas que se lee al seleccionar agenda compartida. Sin query/cuerpo; 200 `{items,nextCursor}`. 400, 401, 404 sin acceso/propietario, 503. |
| `GET /api/v1/shared-agendas/{ownerId}/appointments` y `GET /api/v1/shared-agendas/{ownerId}/appointments/page/{cursor}` | Agenda compartida de propietario elegida por `SharedAgenda`; lectura sin cuerpo. 200 paginado; errores de sesión/alcance según router compartido. |
| `GET /api/v1/assigned-appointments/owner/{ownerId}/appointment/{id}`; `GET /api/v1/shared-agendas/{ownerId}/appointments/{id}` | Detalle de cita en las respectivas agendas. Sin query/cuerpo; respuesta detalle autorizada, 400/401/404/503 según router. |
| `GET /api/v1/shared-agendas/{ownerId}/civil/item/{id}` | Detalle civil visible en agenda compartida. GET sin cuerpo; 200 autorizado, 400/401/404/503. |
| `POST /api/v1/appointments/delegated/{ownerId}` | Crear cita para propietario. JSON incluye `requestKey` UUID, `title`, `reason`, `modality`, `priority`, `timeZone`, `startsAt` ISO con zona resuelta; `place`, `address`, `endsAt`, `categoryIds`, `customModalityId`, `meetingLink` y `phoneNumber` son opcionales/condicionales según modalidad. Ejemplo ficticio válido sin lugar ni dirección: `{"requestKey":"b64f9c77-1a52-42c8-b047-21dbd27d5c91","title":"Consulta","reason":"Seguimiento","modality":"IN_PERSON","priority":"NORMAL","timeZone":"America/Mexico_City","startsAt":"2027-01-12T10:00:00-06:00"}`. `place` y `address` son opcionales en el contrato documentado para este parche. 200/201 `{id,...}`; 409 puede devolver `{code:"OVERLAP_CONFIRMATION_REQUIRED",confirmationToken}` y el reintento agrega `overlapConfirmation`; 400, 404 vínculo, 401, otros conflictos 409, 503/resultado incierto. |
| `GET /api/v1/shared-agendas/{ownerId}/civil/{inicio}/{fin}` y sufijo opcional `/{cursor}` | Consultar citas sin hora compartidas. Fechas AAAA-MM-DD, fin exclusivo, sin cuerpo. 200 con items y nextCursor. 400 rango inválido, 401 o 404 si falta acceso. |
| `POST /api/v1/appointments/delegated-civil/{ownerId}` | Crear sin hora en la agenda de un propietario vinculado. Ejemplo `{"requestKey":"b64f9c77-1a52-42c8-b047-21dbd27d5c91","title":"Visita","reason":"Revisar avances","place":"","modality":"IN_PERSON","priority":"NORMAL","type":"DATE_ONLY","startDate":"2027-01-12"}`. Para ALL_DAY, incluir endDate exclusivo y busy booleano. Se omiten calendarId y visibility. 201 con id, 200 repetición, 400 formato, 401 sesión, 404 vínculo, 409 conflicto o 503. |

### Solicitudes de cambio

| Operación | Contrato observado |
|---|---|
| `GET /api/v1/change-requests/`; `GET /api/v1/change-requests/page/{cursor}` | Bandeja propia de solicitudes, sin query/cuerpo. 200 `{items:[...],nextCursor}`; 400 cursor, 401, 404/503 según consulta. |
| `GET /api/v1/change-requests/{id}` | Detalle autorizado de solicitud. 200 incluye solicitud, estado, `patch`, valores actuales y `versionMatches`; 400 ID, 401, 404, 503. |
| `POST /api/v1/change-requests/` | Asistente propone cambio: `{appointmentId,requestKey,baseVersion,patch}`. `patch` acepta `title`, `reason`, `place` no vacíos, `schedule:{startsAt,endsAt,timeZone}` y/o `reassignment:{assignmentId,targetAssigneeId}`. En `schedule`, `startsAt` es ISO con offset, `endsAt` ISO con offset o `null`, `timeZone` zona IANA; el backend comprueba que cada instante corresponde a la zona y que el fin sea posterior al inicio. El detalle incluye `current.startsAt`, `current.endsAt` y `current.timeZone`. Ejemplo: `{"appointmentId":"8d620a56-a15a-40c9-8aa2-e8c45495832e","requestKey":"1f2ac8ca-8c48-4e26-9f30-4e20d3485807","baseVersion":3,"patch":{"schedule":{"startsAt":"2027-01-12T10:00:00-06:00","endsAt":"2027-01-12T10:30:00-06:00","timeZone":"America/Mexico_City"}}}`. La pantalla crea un requestKey nuevo antes de confirmar y conserva el preparado al reintentar. 201 `{id,expiresAt}`, 200 replay, 400, 401, 404, 412 versión, 409 estado/expiración/idempotencia, 503. |
| `POST /api/v1/change-requests/{id}/reject`; `POST /api/v1/change-requests/{id}/withdraw` | Rechazar como propietario o retirar como solicitante. JSON ejemplo `{"reason":"Ya no es necesario"}` (también se acepta `{}`). `reason` opcional, string recortado 1–4096 si viene. 204, 400, 401, 404, 412, 409, 503. |
| `GET /api/v1/notifications/{notificationId}/change-request` | Desde Avisos obtiene detalle de solicitud asociada; 200 detalle de solicitud autorizado; 400 ID, 401, 404 si notificación/solicitud ya no está accesible, 503. |
| `POST /api/v1/approval/{requestId}/start` | Inicia el desafío después de confirmar en `ApproveChangeRequest`. JSON `{"requestKey":"11111111-1111-4111-8111-111111111111"}`; `{requestId}` y clave son UUID. 202 `{challengeId}`; 400, 401, 409 expiración/idempotencia, 503. En el host de demostración revisado se suministra `deps.approval`; el factory monta el router cuando ese servicio está presente. |
| `POST /api/v1/approval/{requestId}/resend` | Solicita otro código: `{"challengeId":"22222222-2222-4222-8222-222222222222","requestKey":"33333333-3333-4333-8333-333333333333"}`. 202; 400, 401, 503. |
| `POST /api/v1/approval/{requestId}/approve` | Confirma aplicación: `{"challengeId":"22222222-2222-4222-8222-222222222222","requestKey":"44444444-4444-4444-8444-444444444444","code":"ABCD2345"}`. Código de 8 chars `[A-HJ-NP-Z2-9]`. 204 aplicado/replay; 400, 401, 403 condiciones/código, 409 idempotencia, 503. |

### Avisos (buzón interno)

`GET /api/v1/notifications/` y `GET /api/v1/notifications/page/{cursor}` se llaman sin query/cuerpo. Devuelven `200 {items:[{id,kind,createdAt}],nextCursor}`; el cliente valida UUID, fecha ISO y los tipos de solicitud/asignación declarados en `NotificationInbox.tsx`. 400 cursor, 401 sesión, 503. La lectura no envía acuse de lectura ni cambia estado: “sin leer” es estado local de la vista.

Lecturas GET sin cuerpo bajo `/api/v1/notifications/{notificationId}` con uno de estos sufijos: `/assignment-progress` devuelve `{appointmentId,assigneeId,title,revision,currentVersion,kind}`; `/reminder-confirmation` devuelve `{appointmentId,title,version}` solo para confirmación pendiente vigente; `/assigned-appointment` devuelve detalle asignado tras revalidar asignación; `/change-request` devuelve la solicitud vigente. Éxito 200; 400 ID, 401, 404 no disponible/sin vínculo y 503. Los tipos `ASSIGNMENT_REASSIGNED_FROM` solo marcan leído localmente y muestran aviso; no hacen petición adicional.

### Recordatorios (incluye preferencias)

| Operación | Petición, validación y respuestas |
|---|---|
| Preferencias generales: `GET /api/v1/reminder-preferences/` | Sin parámetros/cuerpo. 200 `{offsetsMs:number[]}`. 401, 503. |
| Preferencias generales: `POST /api/v1/reminder-preferences/update` | JSON `{"offsetsMs":[60000,3600000]}`; valores enteros únicos de 60000 a 31536000000 ms, máximo 20; vacío desactiva defaults. UI activa agrega `futureOnly:true`; ejemplo `{"offsetsMs":[60000],"futureOnly":true}`. 200 `{offsetsMs}`; 400 inválido; 401; 409 `{"code":"PENDING_REMINDERS"}` o `{"code":"REMINDER_LIMIT"}`; 503. |
| Por cita: `GET /api/v1/reminders/appointment/{appointmentId}/settings` | Lee configuración/versionado de recordatorios de esa cita. Sin query/cuerpo; 200 `{revision,defaultsMs,offsetsMs:number[] o null}`. 400 ID inválido, 401, 404 cita no accesible, 503. |
| Por cita: `POST /api/v1/reminders/settings` | `{"appointmentId":"8d620a56-a15a-40c9-8aa2-e8c45495832e","revision":3,"offsetsMs":[60000],"saveAsDefault":false,"confirmed":true,"observedOffsetsMs":null,"observedDefaultsMs":[60000]}`; enteros distintos 1 minuto–365 días, no posteriores al inicio, `revision` y valores observados hacen control concurrente. 200 snapshot `{revision,defaultsMs,offsetsMs}`; 400 inválido/aviso vencido, 401, 409/412 conflicto, 503. |
| Destinatarios iniciales: `GET /api/v1/reminders/appointment/{appointmentId}/recipients` y `/page/{cursor}` | Lee propietario, responsables y revisión antes del primer envío. 200 `{ownerId,revision,items:[{id,assigneeId}],nextCursor}`. 401, 400 cursor, 404/503. |
| Primer lote: `POST /api/v1/reminders/initial` | La UI arma y confirma `{"requestKey":"66666666-6666-4666-8666-666666666666","appointmentId":"8d620a56-a15a-40c9-8aa2-e8c45495832e","revision":3,"recipientIds":["22222222-2222-4222-8222-222222222222"],"observedRecipientIds":["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"],"customOffsetMs":[60000],"confirmed":true}`. IDs seleccionados UUID; intervalos adicionales son minutos convertidos a ms; `customOffsetMs:[]` usa preferencias generales salvo opción de UI correspondiente. Mantiene el mismo cuerpo/claves al reintentar. 200 `{"status":"created"}`; 400, 401, 404, 409 límite/estado, 412 revisión, 503. La UI declara que la entrega externa está desactivada. |
| Recordatorios propios: `GET /api/v1/reminders/mine` (y `/page/{cursor}`) | `MyReminders` carga todas las páginas. Sin query/cuerpo; items validados como `{id,appointmentId,dueAt,startsAt,title,revision}`. 401/errores de lectura como en handler. |
| Recordatorios recibidos: `GET /api/v1/reminders/received/owner/{ownerId}` (y `/page/{cursor}`) | Una solicitud por cada vínculo de asistente que la UI conserva como disponible. Misma forma de items; 404 se omite como vínculo no disponible. |
| Cancelar recordatorio propio: `POST /api/v1/reminders/cancel` | JSON `{"reminderId":"55555555-5555-4555-8555-555555555555"}`. 204; 400 inválido, 401, 403/404 no disponible, otros errores dejan resultado incierto y permiten repetir la misma solicitud. Solo se muestra en recordatorios de agenda propia. |
| Panel por cita: `GET /api/v1/reminders/appointment/{appointmentId}` (y `/page/{cursor}`) | Lista de recordatorios de la cita: 200 `{items:[{id,appointmentId,dueAt,title,startsAt,revision}],nextCursor}`; 400 ID/cursor, 401, 404, 503. `GET .../recipients` (y `/page/{cursor}`) entrega `{ownerId,revision,items:[{id,assigneeId}],nextCursor}`. Ambos sin query ni cuerpo. |
| Cambios de recordatorio del panel: `POST /api/v1/reminders/create` | JSON `{"appointmentId":"8d620a56-a15a-40c9-8aa2-e8c45495832e","recipientId":"22222222-2222-4222-8222-222222222222","revision":3,"customOffsetMs":[60000],"confirmed":true}`. 200 `{"status":"scheduled"}`; 400 inválido, 401, 404, 409 límite/estado, 412 revisión, 503. `POST /api/v1/reminders/cancel` usa JSON `{"reminderId":"55555555-5555-4555-8555-555555555555"}`; 204 cancelado, 400/401/403/404/503. |
| Confirmaciones de recordatorios de asignación: `GET /api/v1/reminders/appointment/{appointmentId}/pending-assignment-confirmations`; `POST /api/v1/reminders/confirm-assignment` | La primera consulta devuelve `{revision,items:[{assignmentId,assigneeId,reminders:[{id,dueAt}]}]}`. La segunda recibe `{"assignmentId":"77777777-7777-4777-8777-777777777777","requestKey":"88888888-8888-4888-8888-888888888888","revision":3,"customOffsetMs":[60000],"mode":"CONFIGURE","confirmed":true}` (modo `KEEP` agrega `observedReminders:[{id,dueAt}]`); `mode` es `CONFIGURE`, `NONE` o `KEEP`, hasta 20 offsets distintos de 1 minuto–365 días. 200 `{status:"scheduled" o "without-reminders" o "preserved"}`; 400/401/404/409/412/503. |


### Fuentes de implementación

Web: `Collaboration.tsx`, `CollaborationLists.tsx`, `AssignResponsible.tsx`, `AssignmentPanel.tsx`, `SharedAgenda.tsx`, `SharedAcknowledge.tsx`, `SharedComplete.tsx`, `DelegatedCreate.tsx`, `NotificationInbox.tsx`, `ReminderPreferences.tsx`, `ReminderDialog.tsx`, `InitialReminders.tsx` (montado dentro del panel avanzado de `ReminderPanel`), `MyReminders.tsx`, `ReceivedReminders.tsx`, `ReminderPanel.tsx`, `AssignmentReminderConfirmations.tsx`, `http.ts`. Backend: `application-http.ts`, `assistant-invitations-http.ts`, `assistant-link-http.ts`, `appointment-change-requests-http.ts`, `assigned-agenda-http.ts`, `shared-agenda-http.ts`, `assignment-http.ts`, `internal-notifications-http.ts`, `general-reminder-preferences-http.ts`, `reminder-http.ts`, `timed-appointment-http.ts`.

<a id="ari"></a>

## 5. Ari, conversaciones y voz

Alcance revisado en `apps/web/src` y contrastado con `apps/backend/src/ml-coordinator-http.ts`, `ml-coordinator.ts` y `nlu-history.ts`. Inventario de rutas que el cliente puede invocar desde Ari, chat, controles de aprendizaje o voz; no describe rutas internas del servidor. IDs de ejemplo son ficticios y UUID válidos de muestra.

### Activación y transporte común

- El transporte de Ari solo se crea si `VITE_AGENDA_NLU_TEXT === "1"` (`main.tsx`). Si falta, la vista no ofrece Ari y no se emiten sus peticiones.
- Voz requiere además `VITE_AGENDA_NLU_VOICE === "1"`; `createHttpNluTransport` usa esa bandera por defecto. Las rutas de voz solo se montan en backend web cuando el runtime tiene transcriptor/voz disponible. `feedbackEnabled` tiene valor por defecto `false` y `main.tsx` no lo activa; por ello la UI no muestra envío de valoración ni el transporte ofrece `feedback` en esta integración.
- `getWithSession` y `post` usan `credentials: same-origin`, `cache: no-store`, `redirect: error`, `Accept: application/json`. POST JSON añade `Content-Type: application/json` y `X-Agenda-CSRF: 1`. La sesión usa cookies HttpOnly; no se manda token en JSON. Lecturas `getWithSession` pueden hacer refresh tras 401 y repetir solo la lectura. Las mutaciones no se repiten automáticamente.
- En voz, el helper equivalente usa las mismas credenciales, cache, redirect, Accept y CSRF; su `Content-Type` es JSON o `audio/wav`. El servidor exige protección de origen/CSRF en métodos protegidos. Las rutas aceptan OPTIONS de preflight; no son llamadas funcionales emitidas por este cliente.
- Las rutas NLU se montan bajo `/api/v1/ml`. Ejemplos de cuerpo abajo muestran JSON efectivamente enviado, con UUID ficticios.

### Texto y propuesta NLU

| Método y ruta | Uso y cuerpo enviado | Respuesta útil / errores observables |
|---|---|---|
| `GET /api/v1/appointments/mine` | Antes de cada preparación, obtiene `ownerId` autorizado; sin query ni cuerpo. | 200 con `ownerId`; 401 sesión inválida; otros estados hacen que Ari devuelva no disponible. |
| `POST /api/v1/ml/` | Envía una sola instrucción. Ej.: `{"ownerId":"11111111-1111-4111-8111-111111111111","text":"¿Qué tengo mañana?","controls":[],"continuationId":null,"conversationId":null}`. `ownerId` UUID; texto recortado, 1–1024 unidades de string y hasta 512 caracteres Unicode, sin CR/LF; `controls` hasta 5 objetos con `timeZone` (string ≤128) y/o `visibility` (`PRIVATE`/`SHARED`); IDs opcionales UUID o null. | 201 `{id}`; 400 inválido; 401 no autorizado; 404 alcance no encontrado; 429 `{code:"QUEUE_SATURATED"}`; 503 no disponible. |
| `GET /api/v1/ml/{id}` | Consulta el mismo job; UUID del recibo 201, sin query/cuerpo. Ari inicia polling a 1 s (RUNNING) o 2 s (WAITING), hasta 120 s; errores de red/5xx retroceden hasta 5 s. | 200 estado `WAITING`, `RUNNING`, `CANCEL_REQUESTED`, `STOP_REQUIRED`, `CANCELLED`, `EXPIRED`, `SUCCEEDED` o `FAILED`; al tener resultado publicado, `SUCCEEDED` incluye `result`. 400 ID inválido; 401; 404; 503. |
| `POST /api/v1/ml/{id}/cancel` | Cancela al cerrar/reemplazar turno o al abortar; JSON `{}`. | 200 `{status:"cancelled"}` o 202 `{status:"cancellation-pending"}`; 400/401/404/503. El cliente ignora el cuerpo. |
| `POST /api/v1/ml/{id}/click` | Confirmar, descartar o confirmar solapamiento. Ej.: `{"action":"confirm","proposalId":"22222222-2222-4222-8222-222222222222"}`; `{"action":"discard","proposalId":"…"}`; `{"action":"confirm-overlap","proposalId":"…","confirmationToken":"token-recibido"}`. | 200 con estado de acción, posible token/alternativas; 401; 503. El cliente requiere `status` string, otros errores quedan como no disponible. |

La respuesta NLU publicada puede ser `review` (vistas/propuestas y respuestas), `clarification_required` o `unsupported`/`split_required` (preguntas). El cliente comprueba estado/estructura mínima antes de mostrarla; no confirma una mutación al recibir una propuesta.

### Conversaciones e historial de chat

Solo el modo chat (`interaction === "chat"`) activa `useChatHistory`. Cada carga primero obtiene `ownerId` desde `/api/v1/appointments/mine`, luego consulta los endpoints siguientes. No hay query de navegación; el hash `#chat=<uuid|new>` selecciona conversación en la UI y no se envía al backend.

| Método y ruta | Uso y datos | Respuesta útil / errores |
|---|---|---|
| `GET /api/v1/ml/history/recent/{ownerId}` | Lista recientes, sin cuerpo/query. | 200 `{conversations:[{id,title,revision,lastUsed}],nextCursor:null}` (máx. 10); 400/401/404/503. |
| `GET /api/v1/ml/history/{ownerId}/{conversationId}` | Abre mensajes existentes; UUIDs en segmentos de ruta, sin query/cuerpo. | 200 `{title,revision,messages:[{id,role,content}]}`; 400/401/404/503. Solo mensajes dentro de retención y ámbito autorizado. |
| `POST /api/v1/ml/history/rename` | Renombra. Ej.: `{"ownerId":"11111111-1111-4111-8111-111111111111","conversationId":"33333333-3333-4333-8333-333333333333","revision":2,"title":"Preparación semanal"}`. UUIDs, revisión entero positivo y título recortado no vacío. | 200 `{revision}`; 400/401/404/409 conflicto de revisión/503. |
| `POST /api/v1/ml/history/delete` | Elimina conversación. Ej.: `{"scope":"conversation","conversationId":"33333333-3333-4333-8333-333333333333"}`. | 204; 400/401/404/503. |

Al preparar texto en chat, el `conversationId` activo (o null) viaja dentro del POST NLU descrito arriba. El historial visual registra el ID de conversación devuelto por resultado; no hay un POST de historial separado para cada mensaje en este cliente.

### Aprendizaje de Ari

El panel llama a estas rutas cuando se monta y al elegir activar, pausar o borrar señales. Acceso web autenticado; sin query.

| Método y ruta | Cuerpo | Respuesta útil / errores |
|---|---|---|
| `GET /api/v1/ml/voice/learning` | Ninguno. | 200 `{"enabled":true,"available":true}` (booleanos); 401; 503. |
| `POST /api/v1/ml/voice/learning` | `{"action":"enable"}`, `{"action":"pause"}` o `{"action":"erase"}`. | 200 con `enabled` y `available`; 400 acción/JSON inválido; 401; 503. |

### Voz (bandera de voz activa)

Todas las peticiones de voz usan ID de sesión efímero devuelto al configurar. Las preferencias actuales del panel son `microphone:true`, `notices` booleano, `rate` número (default 1), `name`, `case`, `address`, `time`, `reason` booleanos (defaults false). La opción de llamada añade `handsFree:true`. El servidor vincula revisión de privacidad a cada transcripción/turno. El cliente solo envía WAV con 44–1,920,044 bytes (su límite local); backend valida `audio/wav`, codificación identity, longitud y contenido/estado. Audio se envía como bytes, no base64 JSON.

| Método y ruta | Cuerpo / parámetros | Respuesta útil / errores |
|---|---|---|
| `POST /api/v1/ml/voice/configure` | JSON de preferencias anterior; para llamada `{"microphone":true,"notices":true,"rate":1,"name":false,"case":false,"address":false,"time":false,"reason":false,"handsFree":true}`. | 200 `{status:"configured",id,revision,live?,corrections?}`; errores tratados normalmente como no disponible. El ID expira/revoca al cerrar y el servidor mantiene expiración temporal. |
| `POST /api/v1/ml/voice/{id}/transcribe/{revision}` | Bytes WAV, Content-Type `audio/wav`; revisión entera positiva en ruta. | 200 `{status:"review_required",text,revision,confidence?}` o estado de voz; 400 inválido/obsoleto, 401, 413 límite, 415 media, 503. Texto queda para revisión antes de enviarse a NLU. |
| `POST /api/v1/ml/voice/{id}/prepare` | JSON `{"revision":3,"text":"Revisar cita","controls":[]}`; mismo formato/límites de texto/control que NLU, sin ownerId/continuationId/conversationId. | 200 resultado de preparación NLU; 400 inválido/obsoleto, 401, 503. |
| `POST /api/v1/ml/voice/{id}/confirm/{revision}/{proposalId}` | Bytes WAV, `audio/wav`; confirma explícitamente un único borrador de voz. | Igual manejo de medios y errores de transcripción; resultado de confirmación 200. |
| `POST /api/v1/ml/voice/{id}/click` | Evento de click NLU, ej. `{"action":"discard","proposalId":"22222222-2222-4222-8222-222222222222"}`. | 200 resultado de click; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/alternative` | `{"proposalId":"22222222-2222-4222-8222-222222222222","startsAt":"2026-12-29T15:00:00.000Z"}`. | 200 alternativa/estado; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/correction` | `{"proposalId":"22222222-2222-4222-8222-222222222222","category":"morning","consent":true}`. Categorías accesibles: `morning`, `afternoon`, `evening`, `in_person`, `virtual`, `phone`, `unclear`; cliente exige consentimiento explícito. | 200 `status:"evaluated"` se interpreta como aceptado; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/revoke` | `{}` al cerrar voz o reemplazar sesión. | 204; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/live/{turn}` | Solo si el servidor comunica `live:true`. JSON inicial `{"revision":3,"proposalId":"22222222-2222-4222-8222-222222222222"}` (proposalId opcional). | Respuesta de control/turno; errores se traducen a no disponible. |
| `POST /api/v1/ml/voice/{id}/live/{turn}/frame` | JSON por solicitud: `{"action":"state"}`; `{"action":"frame","seq":0,"pcm":"<base64 PCM ficticio>"}`; o `{"action":"finish","seq":1}`. Secuencia acotada, PCM base64, frames mantenidos temporalmente en RAM y cola local acotada a 12. | 200 estados `waiting`/`ready` y texto parcial cuando llega; 400/401/503. La ruta frame se usa para consultar estado, transmitir frames y finalizar. |

La búsqueda de rutas considera llamadas emitidas por componentes de Ari y su transporte; no incluye endpoints de voz o aprendizaje que no estén montados según capacidades del runtime, ni rutas de otras funciones de agenda/equipo. La disponibilidad de voz en cada sesión depende de las capacidades anunciadas por el servidor.

<a id="pruebas"></a>

## 6. Resultados de verificación

| Comprobación | Resultado local |
| --- | --- |
| `pnpm verify` en `cbab286` | Tipos y lint correctos. Vitest con 8,762 pruebas aprobadas y 37 omitidas. Node y Edge con 43 de 43 aprobadas. |
| Integración del parche de agenda previo | 38 de 38 aprobadas en las suites de colores y colaboración, incluidas propuestas de horario con autorización, conflicto, versión obsoleta y revocación. |
| Compilación web y comprobación estricta de tipos de la entrada web | Correctas. El paquete principal pasó de 659,399 a 393,468 bytes. React se distribuye aparte en 221,715 bytes. |
| Precarga y navegación | La entrada inicial prepara vistas y datos. Volver a Equipo conserva el panel sin nuevas descargas de JavaScript. F5 consulta la sección activa. |
| Pantalla de carga | La posición y el tamaño de Ari permanecieron estables al cargar la aplicación en cinco tamaños de ventana. |

La verificación de ejemplos comprueba la sintaxis JSON. El conjunto de pruebas cubre flujos y contratos seleccionados. No se ejecutó cada ejemplo del documento como una petición independiente.

Las pruebas se hicieron en Windows con Edge y datos ficticios. Las pruebas de integración de agenda se ejecutaron en PostgreSQL de demostración. No se verificó la entrega real de correo. La cobertura global continúa parcial. No se realizaron despliegues ni pruebas de producción.
