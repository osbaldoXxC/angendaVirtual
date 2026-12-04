# A04 — Evidencia parcial del primitivo LOGIN

Estado: PARCIAL. Implementa solo generación del código y digest HMAC ligado a
un UUID de desafío; no es una ruta de autenticación ni crea sesiones.

Base: `a18155f924ad7f32f27f8f9dbb367e4de5af7760` (`develop`); rama local
`feature/a04-login-code-primitive`. Entorno: Windows, Node 24.22.3, pnpm
11.25.0, datos sintéticos. Ninguna credencial real o correo se usó.
Código verificado localmente: `4eea54719b48ea2ea0a2c5be33bf61e707c6981f`.

## Resultado reproducible

- `pnpm install --frozen-lockfile`: PASS; solo el script de `prisma` fue
  permitido en la política `allowBuilds`, pues Prisma 7.10.1 ya está autorizado.
- `pnpm --filter @agenda-virtual/backend exec prisma generate` con
  `DATABASE_URL` ficticia de loopback: PASS.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`: PASS; 6
  pruebas unitarias en tres archivos, incluidas 3 del helper LOGIN.
- `pnpm audit --audit-level high`: PASS, cero vulnerabilidades conocidas tras
  fijar `cross-spawn` 7.1.2 y actualizar el lockfile.
- PostgreSQL 18.7 aislado, puerto localhost efímero: `prisma migrate deploy`
  PASS; `pnpm test:integration`: 13 pruebas PASS. El contenedor se retiró.

## Complemento: consumo transaccional sintético

Base: `e9d85898d769c71a0b8abe9595158dba3e46a94b` (`develop`); rama
`feature/a04-login-transaction-crypto`; commit de prueba local
`96d759cb5a031e2f3b9ca9c5d1dab05d18cd2f81`. Entorno Node 24.22.3 y PostgreSQL
18.7 con imagen `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`, puerto efímero localhost y base desechable.

- `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy`: PASS.
- `node experiments/a04-login-transaction-prototype.mjs`: PASS, 10 escenarios
  con códigos HMAC ficticios; el fixture persiste el digest, no el código.
- `pnpm test:integration`: PASS, 13 pruebas en dos archivos.

Se cubren consumo único, expirado, cuatro fallos y éxito, quinto fallo,
fallos concurrentes cerca del límite, carrera entre éxito y fallo, actor/contexto
incorrectos y rollback. La igualdad exacta de expiración sigue siendo una
comparación SQL de instantes fijos. AP101–AP108 cuentan con evidencia parcial
del componente transaccional; autenticación E2E, emisión de sesión y entrega
siguen NO EJECUTADAS. La ejecución muestra el aviso no fatal
`MODULE_TYPELESS_PACKAGE_JSON` por no declarar el tipo de módulo en
`apps/backend/package.json`; no cambia el resultado de las pruebas.

Las pruebas nuevas cubren alfabeto/longitud, rechazo de códigos malformados,
digest de formato fijo, clave demasiado corta, código incorrecto y digest
reutilizado con otro UUID. AP121–AP123: evidencia parcial del helper, no del
flujo HTTP/correo. AP101–AP108 tienen la evidencia parcial indicada arriba,
pero permanecen NO EJECUTADOS E2E.

G03/G04: PASS para este componente local únicamente. G05 global, G06 global,
sesión, gestión del ciclo de claves, límites por cuenta/IP, emisión/reenvío,
CSRF, entrega Resend y revisión de riesgo/correo: NO EJECUTADOS o pendientes.
La integración y autenticación de usuarios permanecen deshabilitadas.
