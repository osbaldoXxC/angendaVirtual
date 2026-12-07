# A04 — evidencia parcial de finalización LOGIN y sesión

Estado: PARCIAL. Une consumo del desafío LOGIN y emisión de sesión dentro de una
transacción; no implementa contraseña, envío de correo ni HTTP.

Base: `d623632ebca6e21bd54d4bda012b19d2f9cdcba6` (`develop`). Código verificado:
`6a16b2c43c1f1bef6ff6083d5d0dd5e25f39e3a7` (`codex/a04-login-session-completion`).
Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`; PostgreSQL 18.7 aislado con
imagen fijada por digest, puerto loopback efímero y datos ficticios.

`completeLoginAndIssueSession` ejecuta `verifyAndConsumeLoginChallenge` y
`issueAuthenticatedSession` en una sola transacción. Código erróneo contabiliza
su intento y no crea sesión. Un desafío correcto se consume una vez; llamadas
concurrentes producen una sola sesión. Si se requiere elegir una de las cinco
sesiones activas, el rollback conserva el desafío y el paso se reintenta con una
selección válida. Access y refresh se devuelven al caller una vez; la base guarda
solo sus digests. El caller debe transportarlos por el mecanismo seguro aprobado.

- `prisma migrate deploy`, `prisma generate`: PASS; 5 migraciones aplicadas.
- `pnpm test:integration:coverage`: PASS, 10 archivos / 41 pruebas. Módulo
  `complete-login.ts`: 92.85% sentencias, 75% ramas, 100% funciones y líneas.
- `pnpm test:coverage`: PASS, 9 archivos / 27 pruebas; reporte separado.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- Casos parciales para AP82, AP101 y AP108; límite de cinco sesiones también
  probado. No declaran PASS de LOGIN HTTP/E2E ni de AP101–AP108 como flujo entero.

Sin ejecutar: validación de contraseña/cuenta antes del LOGIN, emisión real y
entrega por Resend, sesión parcial HTTP, cookies/CSRF, respuesta móvil,
rate-limit de endpoint, test de correo, AP completos y revisión de riesgo. La
medición V8 unificada más reciente cumple las métricas actuales; G05 permanece
PARTIAL hasta verificar fixtures de agregación V8/Istanbul, según
`docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md`. Faltan escenarios críticos de
extremo a extremo para cerrar A04.

## Incremento de carrera y expiración (A04)

Commit verificado en rama local `codex/a04-login-attempt-limit-race`:
`9db297d3c7fd2a1d04cb4f6d31c1cd9a14a3512e`. El verificador ahora permite
inyectar un reloj y, cuando recibe una función, la evalúa después de obtener el
lock `FOR UPDATE`; conserva fecha fija para las pruebas exactas de límites. La
emisión de sesión toma su instante después del consumo del desafío.

- AP108: carrera sintética de código correcto contra el quinto fallo; un único
  resultado serializable, desafío consumido y ninguna sesión si gana el fallo.
- AP101–AP103: pruebas existentes de antes, exactamente al vencimiento y después.
- Espera de lock: se mantiene una transacción con el desafío bloqueado hasta
  que vence; al adquirir el lock, la verificación deniega y no consume ni
  incrementa intentos.
- Entorno: Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`, PostgreSQL `18.7`
  local desechable, imagen fijada por digest y datos ficticios; cinco
  migraciones aplicadas.
- Comandos: `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy`,
  `pnpm --filter @agenda-virtual/backend exec prisma generate`,
  `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/complete-login.integration.test.ts apps/backend/tests/login-challenge.integration.test.ts`,
  `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage --maxWorkers=1`,
  `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.
- Resultado: migración/generación, suite enfocada (14 pruebas), suite global
  (21 archivos/79 pruebas, cobertura V8: statements 96.98%, branches 93.19%,
  funciones 100%, líneas 98.02%), typecheck, lint y formato PASS.
- Alcance: AP108 y expiración durante lock cubiertos a nivel de primitivas y
  transacción. No cierran LOGIN HTTP/E2E ni A04; G05 permanece PARTIAL por la
  agregación global V8/Istanbul y sus escenarios pendientes.

## Vinculación del intento autorizado D2 — 2026-12-05

Base de trabajo: `fa012b4`. Cambio en el worktree
`feature/a04-login-attempt-bound`; SHA de cierre de rama no registrado en este
reporte. La migración `20261205000200_login_attempt_binding` añade
`attempt_digest` nullable para preservar filas históricas, con restricciones
unique/check. No hace backfill ni borra desafíos existentes.

El flujo persiste únicamente SHA-256 de un secreto opaco de 256 bits y compara
el binding antes de verificar OTP o mutar el desafío. Binding ajeno, ausente o
malformado, y fila histórica con `attempt_digest` NULL, no consume el desafío,
no incrementa intentos y no emite sesión. El intento legítimo mantiene su
posibilidad de completar LOGIN. Esto prueba binding en los servicios cubiertos;
no incluye productor del intento, contrato HTTP, cuotas ni reenvío. D2 queda
parcial, sin afirmar implementación integral.

Entorno: Windows, Node `24.22.3`, pnpm `11.25.0`, PostgreSQL `18.7` sintético
en loopback, datos ficticios.

- `pnpm install --offline --frozen-lockfile --ignore-scripts`: PASS.
- `pnpm --filter @agenda-virtual/backend exec prisma generate`: PASS.
- `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy`: PASS,
  13 migraciones aplicadas.
- `node node_modules/vitest/vitest.mjs run --config vitest.full-coverage.config.mjs --maxWorkers=1 --reporter=dot --coverage --coverage.include=apps/backend/src/login-challenge.ts --coverage.include=apps/backend/src/complete-login.ts apps/backend/tests/login-challenge.integration.test.ts apps/backend/tests/complete-login.integration.test.ts tests/login-code.test.ts tests/opaque-token.test.ts`: PASS, 23 pruebas en 4 archivos.
- V8 del alcance: sentencias 34/36 (94.44%), ramas 30/35 (85.71%), funciones
  4/4 y líneas 32/33 (96.96%). `complete-login.ts` aislado: 70% ramas.
- `pnpm lint`,
  `pnpm typecheck`,
  `pnpm format:check` y `git diff --check`:
  PASS.

AP81/AP82/AP83/AP84: evidencia solo para el binding y los resultados
demostrados por esta suite; no cierre de esos AP como flujos completos. G05 y
A04 permanecen PARTIAL. Productor del intento, HTTP, cuotas y resend no
ejecutados en este alcance.

## Primera emisión de desafío LOGIN D2 — 2026-12-05

Base del bloque: `02ee069`. `createLoginStartService` implementa emisión local
de desafío, con una emisión por cuenta y vinculación al token opaco del intento.
La admisión explícita por cuenta e IP falla cerrada cuando no está disponible o
deniega; se usan proveedores y reloj ficticios, con TTL de 600 s. La evidencia
es parcial para AP81/AP82: cubre la emisión y la asociación en el servicio, no
el flujo completo de autenticación.

No incluye HTTP ni reenvío, y no demuestra comportamiento en producción. La
política de límites real y los umbrales adicionales siguen pendientes; tampoco
se demuestra su configuración operativa. El alcance incluye la regresión de
lectura de credencial obsoleta.

Verificación local en HEAD `f6eee02`, sobre base `develop` `02ee069`:
Windows, Node `24.22.3`, pnpm `11.25.0`, PostgreSQL `18.7` sintético en
loopback, datos ficticios. `prisma migrate deploy` desde
`apps/backend`: 13/13 migraciones PASS. Vitest con `vitest.full-coverage.config.mjs`,
`--maxWorkers=1 --coverage`, incluyendo `login-start.ts`, `login-challenge.ts`
y `complete-login.ts`, y filtros para las tres suites de integración además de
`password-input.test.ts` y `password-hash.test.ts`: 38/38 pruebas PASS (10 de
`login-start`).

Cobertura V8 total del alcance: 81/87 sentencias (93.10%), 52/62 ramas
(83.87%), 7/7 funciones (100%) y 75/79 líneas (94.93%). `login-start.ts`:
47/51 sentencias (92.15%), 22/27 ramas (81.48%), 3/3 funciones (100%) y 43/46
líneas (93.47%). `pnpm lint`, `pnpm typecheck`, `pnpm format:check` y
`git diff --check`: PASS. Evidencia local del alcance; no cierra AP81/AP82 como
flujos completos, G05 global ni A04.

### Reloj después de bloqueos de emisión

En la rama A04, sobre base develop 41bdb7a con cambios locales, Windows y Node 24.22.3, PostgreSQL 18.7 sintético con 17 migraciones: `pnpm test:integration apps/backend/tests/complete-login.integration.test.ts` resultó PASS (8 pruebas). La emisión lee el reloj tras bloquear cuenta y sesión seleccionada, y comprueba nuevamente el vencimiento antes de completar la transacción. ESLint y Prettier dirigidos PASS. Esta evidencia parcial no cierra A04 ni sustituye la verificación consolidada.
