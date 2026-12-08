# Propuesta A04 — transporte de sesiones y selección P47

**Estado: propuesta para revisión; no aprobada ni implementada como contrato.**
Las rutas, cuerpos, respuestas y alternativas de este documento son candidatos.
No habilitan producción ni cierran A04. Los fragmentos de código existentes y
sus pruebas parciales no demuestran este flujo completo.

## Base y límites

Las reglas ya decididas están en [sesiones y reautenticación](SESIONES-Y-REAUTENTICACION.md),
[contrato API](CONTRATO-API.md) y [ADR de sesiones](../decisiones/ADR-A04-SESIONES-Y-TOKENS.md).
Entre ellas: máximo cinco sesiones activas por cuenta, selección explícita de
una propia al llegar al límite, sin seis coexistentes; access opaco de 15 min,
refresh rotatorio y vencimiento absoluto de 30 días, sin ampliación por refresh;
replay del refresh revoca su familia; última actividad informativa sin timeout
de inactividad. La sesión revocada se valida en servidor antes de servir datos.
Web usa cookies HttpOnly/Secure y CSRF ligado a sesión; móvil mantiene access
en RAM y refresh en SecureStore. Single-flight se coordina por sesión.

El [contrato LOGIN local](CONTRATO-LOGIN-HTTP.md) ya describe una frontera
parcial y el código devuelve `409` si requiere selección, pero no entrega un
contexto restringido ni lista elegible. La propuesta requiere cambiar ese
comportamiento; no se presupone compatible ni completado. Deben resolverse P47
y las decisiones de abajo antes de implementarla.

## Transporte candidato

Todas las rutas propuestas se alojan bajo `/api/v1/auth`, usan HTTPS, cuerpos
JSON estrictos cuando se indican, `Cache-Control: no-store` y no colocan secretos
en URL, logs ni telemetría. Las fechas son UTC ISO 8601. El servidor elige el
canal, no confía en un campo del cliente para elegirlo. Las respuestas de error
no contienen tokens ni distinguen cuentas ajenas. `400` representa formato
inválido, `401` credencial ausente, inválida, caducada o revocada, `403` rechazo
de origen/CSRF, `409` conflicto de estado y `503` fallo temporal sin detalle.

| Operación candidata | Entrada | Resultado candidato |
| --- | --- | --- |
| `POST /refresh` | Web: cookie refresh y `{}`; móvil: `{ "refreshToken": "…" }`. | Rotación atómica: web `204` y nuevas cookies; móvil `200` con `{ "accessToken": "…", "refreshToken": "…" }`. Invalidación o replay: `401` genérico; ante replay se revoca la familia. |
| `GET /sessions` | Access válido de la sesión actual. | `200` con `{ "sessions": [{ "id": "uuid", "deviceLabel": null, "createdAt": "…", "lastActivityAt": "…", "expiresAt": "…", "current": true }] }`; solo sesiones activas propias. `deviceLabel` puede ser texto descriptivo y no acredita identidad. |
| `POST /sessions/:id/revoke` | Access válido, `{}` y UUID de sesión. | `204` para sesión propia revocada o ya revocada; ID ajeno o inexistente: `404` genérico. Revocar la actual invalida su familia y limpia las cookies web; móvil elimina credenciales y caché local. |

La propiedad se comprueba en servidor en cada acceso. En revocación se revalida
el actor y la sesión destino dentro de la operación; una sesión ajena nunca
se modifica. Respuesta idempotente para destino propio ya revocado no autoriza
tratar identificadores ajenos como propios. Las operaciones protegidas validan
la sesión incluso antes de un `304`. La expiración de access no debe impedir
usar refresh vigente, ni un refresh debe crear una sesión adicional.

## Protección web y móvil

Para web se propone conservar cookies `__Host-` host-only, `Secure`, `HttpOnly`,
`Path=/` y `SameSite=Strict`; el cliente usa credenciales únicamente hacia el
origen API permitido. `Origin` debe coincidir exactamente y CORS solo admite la
allowlist concreta con credenciales, nunca `*`. Las mutaciones, incluido refresh,
exigen además un comprobante CSRF impredecible **ligado a la sesión**: el servidor
almacena su verificador y compara la cabecera con el estado vigente. SameSite y
una cabecera constante por sí solos no satisfacen este requisito. El preflight
admite únicamente métodos y cabeceras necesarios. Se rechazan cookies duplicadas
o credenciales de canal ambiguas.

Propuesta de bootstrap: tras LOGIN, web recibe el comprobante CSRF en un cuerpo
JSON `no-store`, sin exponer access/refresh; lo mantiene en RAM. Una recarga
puede obtener otro mediante `GET /csrf`, con refresh vigente, sin rotarlo ni
extender su caducidad, verificando origen y política de lectura antes de emitir
la respuesta. El comprobante queda ligado a la misma sesión y deja de valer al
revocarla; su rotación concurrente y convivencia entre pestañas deben definirse
y probarse antes de aprobar el mecanismo. Este cambio modifica el `204` web de
LOGIN existente y requiere decisión expresa. Alternativa: usar un bootstrap
separado también tras LOGIN y conservar su `204`; ambas opciones requieren
revisión de CSRF y CORS. Ninguna permite persistir secretos en LocalStorage o
sessionStorage.

Móvil usa Bearer para access, refresh en el cuerpo de `/refresh`, access en RAM
y refresh en SecureStore. El endpoint móvil no acepta cookies ni señales de
navegador como sustituto de credenciales. Ninguna ruta envía credenciales a
otros hosts. No afirmar revocación o purga remota instantánea de un dispositivo
desconectado; al reconectar debe revalidar antes de datos o sincronización.

## P47: flujo candidato de selección

1. Tras contraseña y OTP válidos, si existen cinco sesiones activas, la
   transacción consume el desafío LOGIN y crea un contexto opaco aleatorio de
   propósito exclusivo `session-selection`, asociado a cuenta y al intento,
   expirable, de un solo uso y sin permisos de agenda. Se devuelve `409` con
   `{ "code": "SESSION_SELECTION_REQUIRED", "selectionToken": "…", "expiresAt": "…" }`.
   El cliente lo conserva solo en RAM y no recibe access ni refresh. La duración
   exacta está pendiente; no se extrapola la vigencia de otro comprobante.
2. `POST /login/session-options` recibe `{ "selectionToken": "…" }` y responde
   `200` con `{ "sessions": [{ "id": "uuid", "deviceLabel": null, "createdAt": "…", "lastActivityAt": "…", "expiresAt": "…" }] }`.
   Solo incluye sesiones activas de esa cuenta, sin tokens ni IP o User-Agent
   completos. El contexto no sirve como access ni para ninguna otra operación.
3. `POST /login/session-selection` recibe `{ "selectionToken": "…", "sessionId": "uuid" }`.
   Bajo bloqueo por cuenta, el servidor revalida contexto, vigencia, propósito,
   selección propia y estado; revoca sesión y familia elegidas, consume contexto
   y crea la nueva sesión en una sola transacción. En éxito entrega tokens por
   el canal elegido como en LOGIN. En fallo o cancelación no revoca ni crea.
   Un `409` genérico indica que cambió el estado y obliga a actualizar opciones;
   contexto inválido, vencido o consumido devuelve `401` genérico.
4. `POST /login/session-selection/cancel` recibe el contexto y lo invalida;
   `204` no afirma que se haya revocado una sesión. Su vencimiento tampoco
   modifica sesiones. Estas operaciones web requieren protección de origen y
   CSRF adecuada al contexto pre-sesión; el token de selección no sustituye la
   protección CSRF. Móvil rechaza cookies y señales de navegador.

Si al confirmar ya hay menos de cinco sesiones por una expiración o cierre
concurrente, se propone devolver `409` sin consumir ni emitir y pedir revisión;
la alternativa de crear sin revocar exige una decisión explícita. Ante una
selección ajena, expirada o revocada no se elige otra automáticamente. Cambio o
recuperación de contraseña invalida también contextos pendientes en la misma
operación de revocación. La creación de contexto debe ser transaccional con el
consumo OTP: no guardar ni pedir otra vez el código como sustituto del contexto.

## Decisiones pendientes para aprobar

1. **P47 duración y custodia:** fijar duración del contexto, invalidación y
   transporte web; valorar token en RAM como arriba frente a cookie HttpOnly de
   propósito restringido. Especificar límite de intentos y cancelación.
2. **Metadatos de selección:** aprobar campos mínimos y si se permite una etiqueta
   de dispositivo proporcionada por cliente; no incluir datos adicionales por
   defecto. Resolver cómo se presenta una sesión sin etiqueta.
3. **Cambio de cupo durante selección:** elegir el comportamiento propuesto de
   `409` o permitir alta sin expulsión con confirmación explícita y revalidación.
4. **CSRF y bootstrap:** elegir una de las dos variantes anteriores y diseñar
   gestión entre pestañas, invalidación, preflight y protección pre-sesión. La
   cabecera constante existente necesita revisión frente al requisito de vínculo.
5. **Pérdida de respuesta de refresh:** elegir recuperación tras resultado
   incierto. La opción conservadora exige LOGIN completo y no reenvía el token
   antiguo; cualquier reintento idempotente necesitaría protocolo y análisis
   explícitos que no debiliten detección de replay. Igual atención a pérdida de
   respuesta después de confirmar selección: no repetir ciegamente la operación.
6. **Forma de errores y revocación:** aprobar `404` para destino ajeno/inexistente,
   semántica idempotente y cuerpos/estados de esta propuesta con los consumidores.

## Coordinación y pruebas requeridas

El cliente coordina un único refresh por sesión, incluidas pestañas web y llamadas
simultáneas; no intercepta recursivamente refresh y hace como máximo un reintento
autorizado de la solicitud original. No reejecuta una mutación de resultado
incierto sin verificar su idempotencia o estado. Ante respuesta de refresh perdida
no presupone que el token antiguo siga vigente: reutilizarlo puede revocar la
familia. Cancelar solicitudes y descartar respuestas tardías de sesión revocada.

Antes de implementación/aceptación: pruebas HTTP web y móvil de origen, CORS,
CSRF ligado, bootstrap, cookies duplicadas, canal cruzado, caché y redacción;
rotación, vencimiento absoluto y replay; refresh simultáneo y pérdida de respuesta;
aislamiento entre cuentas y revocación propia/ajena; cinco altas concurrentes,
dos selecciones simultáneas, selección ajena o vencida, cambio de cupo, expiración
del contexto y rollback ante fallo. Verificar que ningún contexto restringido
acceda a agenda, que no se concedan tokens antes del OTP y que cancelación no
revoque. Usar PostgreSQL real en las pruebas de bloqueo y transacciones; mocks
no demuestran esas garantías. Ninguna de estas pruebas se declara ejecutada aquí.
