# A04 — caducidad de sesión después de bloqueos

Rama `codex/a04-session-clock-after-lock`, base develop
`7017e60c5f99b8e023da82fc057bb8c39a4c4d80`, cambio probado
`ff4f236a57bae9b4fe628c35f5c8d2c127b34970`. Fecha: 2026-12-04.

La revisión de seguridad del subagente `session_review_now` detectó que access
y refresh comparaban vencimientos con una Date previa a esperas PostgreSQL.
Ahora ambas primitivas aceptan un reloj callback que se evalúa tras obtener
el bloqueo de sesión. Access bloquea primero la fila y después revalida digest,
revocación y vencimientos. Refresh toma la hora después de sus dos bloqueos.
Los futuros consumidores HTTP deberán pasar un reloj vivo (`() => new Date()`);
la Date fija queda para consumidores deterministas/fixtures. No hay rutas HTTP
implementadas ni cambio del contrato de registro pendiente.

Pruebas nuevas AP475/AP476: dos clientes y transacciones independientes;
`pg_blocking_pids` confirma la espera del consumidor por el holder específico.
Solo entonces el reloj avanza de vencimiento menos 1 ms a vencimiento exacto.
Tras liberar el bloqueo, access/refresh retornan null; sesión íntegra sin
cambios y único refresh sin consumir. Liberación de ambas transacciones y
limpieza de fixtures incluso al fallar.

Entorno Windows, Node 24.22.3, pnpm 11.25.0, Prisma 7.10.1, PostgreSQL 18.7
con digest `sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`.
Base vacía aislada, puerto loopback, cinco migraciones PASS; contenedor temporal
retirado al terminar. Solo datos ficticios.

- `pnpm test:integration`: PASS, 11 archivos/48 pruebas.
- `pnpm test`: PASS, 13 archivos/41 pruebas existentes.
- Typecheck, lint y formato: PASS; diff sin errores de espacios.
- Commit funcional: 153 altas+bajas, dentro del límite 200.

Resultados locales: CI de este SHA NO EJECUTADO; sin push/PR/merge. Estas
regresiones prueban la frontera durante lock, no los flujos completos AP475/
AP476 por HTTP o móvil. A04, G04 global y G05 permanecen PARTIAL. No se midieron
rendimiento ni cobertura nueva global; no se afirma cierre de seguridad.

## Emisión de sesión tras espera de cuenta — 2026-12-07

En la base `41bdb7a`, el reloj se evaluaba antes de esperar el bloqueo de la
cuenta durante la emisión. Una comprobación local con Node 24.22.3 y una
transacción simulada avanzó el reloj mientras se adquiría dicho bloqueo: la
base devolvió `selection-required` con cinco sesiones ya vencidas, mientras
el cambio local devolvió `issued` con la hora posterior al bloqueo. Esta
comprobación aislada no sustituye una prueba PostgreSQL.

La corrección pasa el reloj a `issueAuthenticatedSession` y lo evalúa tras
`FOR UPDATE`. Se añadió una prueba de integración que espera el bloqueo real,
hace vencer una de cinco sesiones y comprueba cupo y tiempos. Su resultado es
**NO EJECUTADO**: en este checkout no hay dependencias completas ni PostgreSQL.
Tampoco se ejecutaron lint, typecheck, formato, cobertura o CI. A04 permanece
PARTIAL y no se declara cierre de AP ni de sus gates.

Comprobación adicional local: Node 24.22.3 transformó los tres archivos
TypeScript modificados y validó su sintaxis JavaScript sin dependencias: PASS.
Esta comprobación no realiza typecheck ni ejecuta la prueba de integración.
Vitest 5.1.1 responde a `--version` desde la descarga parcial, pero un intento
local de ejecutar `tests/opaque-token.test.ts` terminó en error de arranque
`ERR_MODULE_NOT_FOUND` para `rolldown`; no se ejecutó ninguna prueba. No se
usó pnpm ni se instaló nada en esta comprobación.
