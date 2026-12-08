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

## Montaje con LOGIN

`createSessionHttpApp` monta los routers de LOGIN y recuperación inicial bajo
`/api/v1/auth` en la misma aplicación. Ambos reciben el mismo canal y, en
web, la misma configuración de origen. La fábrica acepta las dependencias de
ambos servicios y deja la apertura del listener al consumidor. Véase
[`session-http.ts`](../../apps/backend/src/session-http.ts).

El registro conserva su fábrica y parser propios. Montar ese parser antes
de los otros routers leería sus cuerpos antes del control de origen y de
tipo, codificación y tamaño que les corresponde. Su integración en una
única entrada debe circunscribir el parser a las rutas de registro.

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

### Flujo HTTP de LOGIN a emisión inicial (AP109 y AP1131)

En la base `b6ac08f567f37c65bc086c84a43736237bbdb772` con el cambio de prueba,
Node `24.22.3` y PostgreSQL `18.7` sintético en loopback, las 17 migraciones
pasaron. La comprobación dirigida se ejecutó con:

```text
pnpm test:integration apps/backend/tests/login-http.integration.test.ts -t "delivers initial recovery codes"
```

PASS (1 prueba ejecutada y 4 fuera del filtro). La prueba encadena los
adaptadores HTTP de LOGIN y recuperación. Antes de completar LOGIN, la
inicialización responde `401`. La cookie emitida al completar LOGIN permite
pedir de forma explícita diez códigos únicos en una respuesta `201`. Una
segunda solicitud responde `409` vacío y el conjunto sigue siendo de diez.
La verificación consolidada de A04 y su cobertura siguen pendientes.

Se repitió la comprobación dirigida sobre la base `c20cd6f` con la fábrica
común y un solo listener local. PostgreSQL aplicó 17 migraciones y la prueba
pasó (1 ejecutada, 4 fuera del filtro). ESLint de los dos archivos TS y
`git diff --check` también pasaron.
