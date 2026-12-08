# A04 — evidencia parcial de revocación de sesiones

Estado: PARCIAL; componente de persistencia integrado localmente, todavía sin
flujo de cambio de credencial ni endpoint.

Base: `b0be10eeba37aec2ebd13188da3bc1f76e161648` (`develop`). Código:
`56f17a7b8e16a1c4cfa1fcc4f6ede0cb67becf2e` (`codex/a04-session-revocation`).
Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`; PostgreSQL 18.7 desechable,
imagen fijada por digest, loopback efímero y datos ficticios.

`revokeAllUserSessions(transaction, userId, now)` valida el UUID, bloquea la fila
de usuario y revoca todas sus sesiones activas dentro de la transacción del
caller. El bloqueo se comparte con la emisión de sesiones. No crea sesiones ni
modifica sesiones de otras cuentas; repetirlo es idempotente. El caller debe
invocarlo en la misma transacción que el cambio de contraseña/correo.

- `prisma migrate deploy`: PASS, 5 migraciones existentes aplicadas en base
  aislada; `prisma generate`: PASS.
- `pnpm test:integration:coverage`: PASS, 9 archivos / 37 pruebas; cubre cuenta
  desconocida, ID inválido, aislamiento entre cuentas, múltiples sesiones,
  idempotencia y rollback. La cobertura global de integración separada fue
  55.30/51.41/57.89/55.08% (sentencias/ramas/funciones/líneas); no satisface
  G05. El reporte no atribuye cobertura al archivo nuevo.
- `pnpm test:coverage`: PASS, 9 archivos / 27 pruebas; reporte unitario separado.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.

Sin cambio de credencial, no demuestra revocación del contexto de alta, desafíos,
comprobantes o propuestas. Reautenticación, LOGIN completo posterior, clientes,
refresh/logout HTTP, prueba end-to-end, AP completos, riesgo/legal y G05 global
siguen pendientes. No se declara PASS de cambio de contraseña o correo.

## Prueba preparada de carrera refresh/revocación — 2026-12-07

Se añadió `apps/backend/tests/session-refresh-revocation.integration.test.ts`
para comprobar los dos órdenes de commit mediante bloqueo PostgreSQL y la
invalidez posterior de access y refresh. Node 24.22.3 validó su sintaxis;
**la prueba no se ejecutó** por falta de PostgreSQL aislado y dependencias
completas. Esta evidencia no acredita el resultado de la carrera ni cierra A04.
La preparación y los errores de espera liberan y esperan ambas transacciones;
la sintaxis se verificó nuevamente con Node. Integración: NO EJECUTADA.
