# A04 — contrato HTTP de LOGIN

Estado: contrato local implementado y verificado parcialmente; no incluye
recuperación, renovación de tokens ni despliegue.

El router se monta bajo `/api/v1/auth` antes de cualquier parser de body.
Acepta solo `application/json` (opcional `charset=utf-8`), sin compresión,
queries ni propiedades adicionales. Límite del body: 32 KiB. Respuestas sin
cuerpo salvo donde se indica; todas llevan `Cache-Control: no-store`.

| Ruta | Cuerpo estricto | Resultado |
|---|---|---|
| `POST /api/v1/auth/login` | `{email,password}` | `202` JSON `{challengeId,attemptToken}`; respuesta neutra aun si no hay cuenta/credencial válida |
| `POST /api/v1/auth/login/resend` | `{challengeId,attemptToken,requestId}` | `202` vacío, neutral |
| `POST /api/v1/auth/login/verify` | `{challengeId,attemptToken,code,selectedSessionId?}` | Web: `204` vacío y cookies; móvil: `200` JSON `{accessToken,refreshToken}` |

Email usa el parser de identidad aprobado; contraseña pasa la validación común.
Los tres objetos son estrictos. `challengeId`, `requestId` y
`selectedSessionId` (si se envía) son UUID; `attemptToken` es el token opaco de
43 caracteres; `code` son ocho caracteres `[A-HJ-NP-Z2-9]`.

Entradas malformadas o campos extra: `400`; body sobre límite: `413`;
Content-Type/codificación no admitidos: `415`; intento web sin origen/CSRF
válido o señales de navegador en canal móvil: `403`; IP de socket no
disponible/no válida: `503`. Verificación denegada (código incorrecto o
intento inválido): `401` vacío. Si el código y la prueba del intento son
válidos y ya hay cinco sesiones activas, `409` devuelve
`{status:"selection-required",sessions:[{id,deviceLabel,lastActivityAt}]}`.
Solo incluye sesiones activas de la cuenta autenticada y metadatos mínimos.
No emite cookies ni tokens y no consume el desafío: la persona vuelve a enviar
el código y la prueba originales con `selectedSessionId` antes de su
vencimiento. Una selección inválida devuelve `409` vacío. La selección propia
se revalida y su revocación y la nueva emisión son atómicas; si cambia el cupo
o vence el desafío, no se crea una sesión.
Fallos inesperados de dependencia: `503` vacío. Rutas no montadas: `404`.
No se exponen errores internos ni detalles de identidad.

La emisión inicial y las fases de reserva, toma para envío y registro de
resultado del reenvío usan la misma autoridad journal y fence experimental
asociada al cliente PostgreSQL. Si falta esa autoridad, no se emite ni envía;
la respuesta de inicio o reenvío sigue siendo neutra. Si el commit de emisión,
reserva o toma es incierto, no se invoca al proveedor. La toma se confirma antes
del envío, fuera de la transacción; repetir el mismo `requestId` no reenvía,
incluso si el resultado del proveedor o su registro queda incierto. La aceptación
del proveedor no demuestra entrega. Esta integración está implementada sin
validar y no acredita protección RPO ni habilita el supervisor.

## Frontera web y móvil

El canal lo elige el servidor. Web requiere origen HTTPS exacto configurado y
`X-Agenda-CSRF: 1` en cada POST. Preflight admite solo POST y las cabeceras
`Content-Type`/`X-Agenda-CSRF`, devuelve `204` y habilita credenciales únicamente
para ese origen. Las cookies de sesión usan nombres `__Host-agenda_access` y
`__Host-agenda_refresh`, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sin
`Domain`; vigencias 15 min y 30 días respectivamente. Solo se escriben tras
OTP válido.

Móvil rechaza `Origin`, `Cookie` y cabeceras `Sec-Fetch-*`. No escribe cookies;
devuelve access/refresh en JSON únicamente tras OTP válido, para el adaptador
móvil aprobado. Ambos canales usan la IP de `request.socket.remoteAddress`, no
una IP de body o cabecera reenviada. El entorno de transporte debe entregar una
dirección de socket confiable.

## Verificación local

Pruebas dirigidas sobre `56dbe35` más los cambios del bloque, con Windows,
Node `24.22.3` y PostgreSQL `18.7` sintético en loopback: 15 migraciones;
Vitest full config (`--maxWorkers=1 --coverage`, include `login-http.ts`):
4/4 pruebas PASS. V8 de `login-http.ts`: 101/110 sentencias (91.81%), 55/61
ramas (90.16%), 20/21 funciones (95.23%) y 100/109 líneas (91.74%).
Verificaciones `pnpm lint`, `pnpm typecheck`, `pnpm format:check` y
`git diff --check`: PASS. Tras fast-forward a `a020066`, `prisma generate` y
`typecheck` volvieron a pasar; la
suite global sigue pendiente de CI.

Una primera prueba móvil con `fetch` incluía automáticamente `Sec-Fetch-*` y
ejercitaba incorrectamente la barrera del canal. Se sustituyó ese fixture por
`node:http` para controlar las cabeceras; no se atribuye ese falso rechazo a un
fallo del contrato implementado. La evidencia no demuestra recuperación,
refresh, producción ni cierre global de A04/G05.

## Evidencia parcial — selección de sesión por límite (8 dic 2026)

El usuario aprobó devolver `409` con una lista mínima de sesiones propias únicamente después de validar contraseña y código OTP. Verificación del diff sobre base `c34c846`, en Windows con Node `24.22.3` y PostgreSQL `18.7` sintético en loopback: 17 migraciones; 17 pruebas de `complete-login`/`login-http`: PASS. TypeScript (`tsc`), ESLint, Prettier y `git diff --check`: PASS. Un primer intento independiente fue rechazado por usar un nombre de base de datos incorrecto; la repetición con el nombre correcto pasó. Cobertura y CI: no ejecutados. RPO operativo: pendiente; esta evidencia no lo demuestra.
