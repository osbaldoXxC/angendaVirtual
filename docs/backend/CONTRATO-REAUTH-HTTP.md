# Contrato HTTP de reautenticación y regeneración

Estado: contrato local implementado; evidencia parcial precommit. El router se
monta bajo `/api/v1/auth` y requiere sesión de acceso vigente. No abre listener
por sí mismo. La verificación por correo es el segundo paso aprobado para D3;
no se presenta como MFA conforme a NIST.

## Transporte y protección

- Web: enviar únicamente la cookie de acceso `__Host-agenda_access`, emitida
  con `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/` y sin `Domain`, conforme
  al contrato de LOGIN. El router rechaza `Authorization` en este canal. Los
  POST exigen el `Origin` HTTPS configurado exactamente y `X-Agenda-CSRF: 1`;
  el preflight acepta solo ese origen, método POST y cabeceras permitidas
  (`Content-Type`, `X-Agenda-CSRF`). CORS permite credenciales solo al origen
  configurado.
- Móvil: enviar `Authorization: Bearer <access-token>`; el token de acceso
  permanece en RAM según la política móvil. Se rechazan cookies, `Origin` y
  cabeceras `Sec-Fetch-*` en este canal.
- JSON debe usar `Content-Type: application/json`; se rechazan cuerpos vacíos,
  campos adicionales, query strings y entradas que no coincidan con el esquema.
  Respuestas y preflight llevan `Cache-Control: no-store`; no se emite ETag.
  Los tokens y secretos no se incluyen en URL ni respuestas de error.

## Rutas

| Método y ruta | Entrada JSON estricta | Resultado |
| --- | --- | --- |
| `POST /api/v1/auth/reauth/start` | `{ "password": string }` | `202 { "challengeId": uuid }` al iniciar; `401` si no se autoriza. |
| `POST /api/v1/auth/reauth/start` | `{ "challengeId": uuid, "requestId": uuid }` | `202` vacío para solicitar reenvío; el destino de correo y la idempotencia se rigen por el servicio. |
| `POST /api/v1/auth/reauth/verify` | `{ "challengeId": uuid, "code": string }` | `200 { "proof": string }` al verificar; `401` si no se autoriza. El código mal formado como texto llega al servicio para contabilizar intentos. |
| `POST /api/v1/auth/recovery-codes/regenerate` | `{ "proof": string }` | `201 { "codes": string[] }` al regenerar; `401` si el comprobante no autoriza la operación. |

Los UUID se normalizan a minúsculas. La prueba D3 es de un solo uso, vence a
los cinco minutos y queda vinculada a cuenta, sesión y acción; no se devuelve
una sesión nueva. La regeneración debe completar atómicamente antes de retirar
el conjunto anterior. No reenviar códigos de recuperación por correo ni
registrarlos.

## Estados de frontera

- `400`: JSON/esquema inválido, campos extra o query string.
- `401`: falta credencial de acceso, token opaco mal formado, o servicio no
  autoriza la operación.
- `403`: origen/CSRF no válido, canal web/móvil cruzado o preflight rechazado.
- `415`: tipo de contenido distinto de JSON.
- `503`: fallo interno de servicio o dirección IP de socket ausente/no válida
  al iniciar o reenviar un desafío.
- `204`: preflight web permitido.

El router no define rutas de recuperación inicial, cambio de contraseña,
renovación de sesión, listado/revocación de sesiones ni invitaciones. Las rutas
de sesión y aprobación marcadas candidatas en
`SESIONES-Y-REAUTENTICACION.md` no quedan aprobadas por esta implementación.

## Evidencia local

Base `b74906f`; código y pruebas locales en `21fc94c`; Node 24.22.3 y PostgreSQL 18.7 sintético. `prisma migrate
deploy`: 17 migraciones PASS. Matriz previa: 3 archivos/20 pruebas PASS; filtro
final `reauth-http`: 1 archivo/3 pruebas PASS. Lint, typecheck,
`format:check` y `diff-check`: PASS. V8 de `reauth-http.ts`: 43/47 sentencias,
16/18 ramas, 8/8 funciones y 42/46 líneas. Cobertura parcial del alcance,
evidencia precommit; no demuestra integración global, despliegue ni producción.
