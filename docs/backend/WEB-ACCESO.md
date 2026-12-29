# Acceso web: peticiones observadas

[Volver al índice de funciones y encabezados HTTP](WEB-API.md)

Inventario de llamadas de autenticación, registro, recuperación, sesiones, perfil y colores presentes en `apps/web/src` y rutas correspondientes del backend. Los ejemplos son ficticios. Los cuerpos se envían como JSON; `{}` indica objeto vacío. No hay query parameters en estas operaciones.

## Transporte común

`post()` y `getWithSession()` usan `fetch` con `credentials: "same-origin"`, `cache: "no-store"`, `redirect: "error"` y `Accept: application/json`. Cada POST con cuerpo agrega `Content-Type: application/json` y `X-Agenda-CSRF: 1`; las rutas web validan origen/CSRF mediante `protectAuthRequest`. Las llamadas de login, login/verify y email/verify agregan `X-Agenda-Remember: 1`. La sesión web viaja en cookies `HttpOnly`, `Secure`, `SameSite=Strict`; no se manda token en JSON ni Authorization. GET no agrega CSRF. `getWithSession` ante 401 hace un único refresh compartido y repite solo la lectura; no repite mutaciones. `postColorChange` usa el mismo origen, JSON, CSRF y `keepalive: true`.

Las rutas de auth se montan bajo `/api/v1/auth` (`application-http.ts`). POST está protegido contra origen/CSRF. JSON inválido o esquema estricto inválido produce 400; límite/cuerpo excesivo puede producir 413 y fallos de servicio 503, salvo respuestas específicas indicadas. No se documentan encabezados de respuesta no consumidos por el cliente.

## Inicio de sesión y registro

| Método y ruta | Propósito y requisitos | JSON enviado (ejemplo ficticio válido) | Éxito y errores observados |
|---|---|---|---|
| POST `/api/v1/auth/login` | Iniciar autenticación; email válido, contraseña aceptada por la política de entrada. `selectedSessionId` opcional UUID para elegir entre sesiones. Sin sesión previa requerida. | `{"email":"ana.ejemplo@example.test","password":"Clave-ficticia-2026!"}` | 204 completa sesión y cookies; 202 devuelve `{challengeId,attemptToken}` para código; 409 devuelve `status:"selection-required"` y sesiones al requerir selección. 400 cuerpo inválido; 401 selección no autorizada; 503 servicio/IP no disponible. |
| POST `/api/v1/auth/login/verify` | Completar desafío. Requiere `challengeId` UUID, `attemptToken` opaco (43 caracteres base64url con último carácter permitido por patrón), código de 8 chars `A-H,J-N,P-Z,2-9`; `selectedSessionId` UUID opcional. | `{"challengeId":"11111111-1111-4111-8111-111111111111","attemptToken":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","code":"ABCD2345"}` | 204 sesión completada; 409 selección requerida; 400 esquema/código inválido; 401 prueba/challenge no autorizado o inválido; 503 fallo del servicio. |
| POST `/api/v1/auth/login/resend` | Solicitar reenvío del código; desafío y prueba de intento más UUID `requestId`. | `{"challengeId":"11111111-1111-4111-8111-111111111111","attemptToken":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","requestId":"22222222-2222-4222-8222-222222222222"}` | 202 solicitud recibida; 400 esquema inválido; 503 fallo del servicio. |
| POST `/api/v1/auth/register` | Solicitar código de alta para email válido. | `{"email":"ana.ejemplo@example.test"}` | 202; 400 email/cuerpo inválido; 503 servicio, IP o cuerpo no procesable. |
| POST `/api/v1/auth/email/resend` | Pedir otro código de alta para email válido. | `{"email":"ana.ejemplo@example.test"}` | 202; 400 inválido; 503 indisponibilidad. |
| POST `/api/v1/auth/email/verify` | Verificar registro: email, código de 8 caracteres `A-Z2-9` y contraseña válida. | `{"email":"ana.ejemplo@example.test","code":"ABCD2345","password":"Clave-ficticia-2026!"}` | 204; 400 entrada/código inválido o verificación no completada; 503 indisponibilidad. El web entrega cookie de dispositivo cuando la verificación termina correctamente y el canal lo permite. |

## Sesión y dispositivos

| Método y ruta | Propósito y requisitos | JSON/query | Éxito y errores observados |
|---|---|---|---|
| POST `/api/v1/auth/refresh` | Rotar sesión usando cookie refresh web; sesión/cookie vigentes. | `{}` | 204 y cookies rotadas; 400 cuerpo inválido; 401 cookie ausente, malformada, revocada o inválida; 503 error interno. El cliente solo considera éxito 204. |
| POST `/api/v1/auth/logout` | Revocar la sesión identificada por refresh cookie y limpiar cookies. | `{}` | 204; 400 cuerpo inválido; 401 refresh ausente/inválido; 503 error interno. |
| GET `/api/v1/auth/sessions` | Listar sesiones activas propias y `currentSessionId`. Sesión autenticada. El cliente web agrega `X-Agenda-Cache: 1`; es opcional en el contrato. | Sin cuerpo ni query. | 200 `{sessions,currentSessionId}`; cuando canal web recibe `X-Agenda-Cache: 1`, añade `calendarKey` opaco, secreto y ligado a usuario/sesión. No copiar ni registrar su valor. Sin encabezado o en otros canales no se incluye. 401 no autenticado/revalidación fallida; 503 error interno. El lector valida por sesión `id`, `deviceLabel` (string/null), `createdAt` y `lastActivityAt` strings. |
| POST `/api/v1/auth/sessions/:id/revoke` | Revocar una sesión propia; `:id` UUID. | Ejemplo ruta `/api/v1/auth/sessions/33333333-3333-4333-8333-333333333333/revoke`; `{}` | 204; revocar sesión actual también termina su sesión web y limpia cookies; 400 UUID/cuerpo inválidos; 401 no autenticado; 503 error interno. |
| POST `/api/v1/auth/sessions/revoke-others` | Revocar todas las otras sesiones del usuario. | `{}` | 204; 400 cuerpo inválido; 401 no autenticado; 503 error interno. |
| POST `/api/v1/auth/sessions/current/label` | Guardar etiqueta explícita para sesión actual. `label` string no vacío tras trim, hasta 100 chars, sin controles; o null para borrar. | `{"label":"Laptop personal"}` | 204; 400 etiqueta/cuerpo inválidos; 401 no autenticado; 503 también si no se admite autoridad de escritura RPO. |

## Recuperación, códigos y reautenticación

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

## Perfil y colores de citas

| Método y ruta | Propósito y requisitos | JSON/query | Éxito y errores observados |
|---|---|---|---|
| GET `/api/v1/profile/` | Leer perfil web autenticado. Respuesta usada: `sessionId`, `version`, `username` y `photo` (string/null). | Sin cuerpo/query. | 200; UI también trata 401/403 como pérdida de autorización; 503/otros fallos muestran error. Disponible solo en canal web. |
| POST `/api/v1/profile/update` | Actualizar perfil con control optimista. UUID `sessionId` debe ser sesión actual; `version` entero 0–2147483646; `username` 3–24 chars, inicia letra y sigue letras/números/`_` (backend trim y minúsculas); `photo` opcional base64 o null, imagen WebP validada por backend. | `{"sessionId":"77777777-7777-4777-8777-777777777777","version":0,"username":"ana_demo"}` | 204; 400 formato inválido; 401/403 no autorizado; 409 nombre ocupado; 412 perfil obsoleto; 503 error de servicio/autoridad. |
| GET `/api/v1/appointment-colors/` | Leer preferencias visuales de la sesión autenticada. | Sin cuerpo/query. | 200 `{sessionId,colors:[…]}`. Grupo/cita/color usa `{target,color}`; `target` puede ser grupo `timed/shared/civil/urgent`, UUID de cita propia o `visual-accent`, con color `#RRGGBB`. `visual-wash` usa `{target:"visual-wash",wash}` con entero 0–12. 401 no autorizado; 503 fallo interno. |
| POST `/api/v1/appointment-colors/update` | Cambiar color de grupo/cita, color de acento, intensidad de `visual-wash`, borrar una preferencia, o reiniciar preferencias. El `sessionId` debe coincidir con sesión autenticada. | Color grupo: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"timed","color":"#336699"}`; acento: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"visual-accent","color":"#336699"}`; lavado: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"visual-wash","wash":6}`; borrar: `{"sessionId":"77777777-7777-4777-8777-777777777777","target":"timed","color":null}`; reiniciar: `{"sessionId":"77777777-7777-4777-8777-777777777777","reset":true}` | 204; 400 cuerpo inválido, hex distinto de `#` más seis dígitos, `wash` fuera de 0–12/no entero o combinación de campos inválida; 401 sesión no autorizada; 404 UUID sin cita propia vigente; 503 error interno/autoridad. `target` de grupo es `timed`, `shared`, `civil` o `urgent`; `visual-accent` acepta `color`; `visual-wash` acepta únicamente `wash`; wash se devuelve como entero 0–12. |

## Fuentes de implementación

Cliente: `apps/web/src/http.ts`, `AgendaApp.tsx`, `Registration.tsx`, `PasswordReset.tsx`, `RecoveryCodes.tsx`, `RegenerateRecoveryCodes.tsx`, `SessionManager.tsx`, `UserProfile.tsx`, `appointment-colors.ts`. Backend y montaje: `apps/backend/src/application-http.ts`, `login-http.ts`, `registration-router.ts`, `session-http.ts`, `recovery-http.ts`, `user-profile.ts`, `appointment-colors.ts`, con frontera común en `auth-http-boundary.ts`.
