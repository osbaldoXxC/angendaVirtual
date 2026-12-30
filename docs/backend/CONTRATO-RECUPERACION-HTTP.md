# A04 — contrato HTTP de recuperación inicial

Estado: contrato local de estado e inicialización implementado y probado en
PostgreSQL sintético. La interfaz de presentación permanece fuera de este
bloque.

Montaje bajo `/api/v1/auth`, antes de parser global. Todos los resultados usan
`Cache-Control: no-store` y no emiten ETag.

| Ruta | Autenticación | Cuerpo | Respuesta |
|---|---|---|---|
| `GET /api/v1/auth/recovery-codes/status` | Sesión autenticada | Sin cuerpo | `200` JSON `{initialized:boolean}`; no incluye códigos |
| `POST /api/v1/auth/recovery-codes/initialize` | Sesión autenticada | `{}` exacto | `201` JSON `{codes:[...]}` con diez códigos, una sola vez |

Inicializar nuevamente o perder la carrera concurrente de la primera emisión
responde `409` vacío. Autenticación faltante, inválida o no vigente: `401`
vacío. Body distinto de `{}`: `400`; Content-Type no admitido: `415`; exceso
del límite de 32 KiB: `413`; origen/CSRF o señales de navegador no permitidas:
`403`; fallo inesperado de dependencia: `503`. Las respuestas de error no
incluyen detalles internos.

La emisión es atómica: ante dos solicitudes simultáneas, una devuelve `201` y
la otra `409`; no se entrega un conjunto dos veces. Los códigos salen solo en
la respuesta protegida de inicialización; no se envían por email ni se ponen
en URL o logs. El status solo revela `{initialized}`. El endpoint no crea una
sesión nueva. La visualización/copia/descarga segura corresponde a una
interfaz posterior de W01. La reautenticación D3 para regeneración es un flujo
y ruta separados.

## Aislamiento de canales

En web, usar exclusivamente la cookie de access `__Host-agenda_access`; el
router rechaza Authorization bearer en ese canal. Exige origen HTTPS exacto
configurado y `X-Agenda-CSRF: 1` en POST. La cookie no se vuelve a emitir. El
preflight permite solo el método correspondiente y cabeceras
`Content-Type`/`X-Agenda-CSRF`, con credenciales para el origen exacto.

En móvil, usar `Authorization: Bearer <accessToken>`; no se aceptan cookies,
Origin ni cabeceras `Sec-Fetch-*`. No se emiten cookies. No se acepta query
string en estas rutas. El flujo de verificación inicial de correo permanece
separado y conserva su respuesta `204` vacía.

## Verificación local

Node `24.22.3`, PostgreSQL `18.7` sintético en loopback, base `610fa6f`;
`prisma migrate deploy`: 16 migraciones PASS. Vitest full config,
`--maxWorkers=1 --coverage`, filtros para `recovery-http`, `login-http` y
`recovery-initial` de integración: 11/11 pruebas PASS en 3 archivos.

V8 `recovery-http.ts`: 44/45 sentencias, 30/30 ramas, 8/8 funciones y 41/42
líneas. `auth-http-boundary.ts`: 70/76 sentencias, 50/58 ramas, 14/15
funciones y 67/72 líneas. Lint, typecheck, formato y `git diff --check`: PASS.
Esto es evidencia local de estos servicios; no acredita la UI W01, D3,
producción ni cierre global A04/G05.
