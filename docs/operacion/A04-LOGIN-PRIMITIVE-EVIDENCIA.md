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

Las pruebas nuevas cubren alfabeto/longitud, rechazo de códigos malformados,
digest de formato fijo, clave demasiado corta, código incorrecto y digest
reutilizado con otro UUID. AP121–AP123: evidencia parcial del helper, no del
flujo HTTP/correo. AP101–AP108 permanecen NO EJECUTADOS E2E; el experimento de
transacción anterior recibe un booleano y no llama este helper.

G03/G04: PASS para este componente local únicamente. G05 global, G06 global,
sesión, gestión del ciclo de claves, límites por cuenta/IP, emisión/reenvío,
CSRF, entrega Resend y revisión de riesgo/correo: NO EJECUTADOS o pendientes.
La integración y autenticación de usuarios permanecen deshabilitadas.
