# A04 — Evidencia parcial del primitivo LOGIN

Estado: PARCIAL. Este checkpoint documenta la generación y digest HMAC ligados a
un desafío. `A04-LOGIN-SESSION-EVIDENCIA.md` registra el servicio transaccional
posterior que consume el desafío y crea la sesión; todavía no hay ruta HTTP.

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

## Persistencia y consumo atómico PostgreSQL — parcial

- Base `develop` antes del cambio: `318e0e1ac20a314529cc27af96583f15bd19124d`.
  Migración/esquema: `2e962c0c13cbcd50a9db96b331cac2dcf25b3784`; servicio y
  pruebas: `8c1ba6cfb30fda10be6ffb4d5a6879c45d10802b`, rama
  `feature/a04-login-challenge-consumption`.
- `login_challenges` guarda solo el digest HMAC, dueño, contador limitado a
  cinco, emisión, expiración y consumo. La migración valida formato del digest,
  intentos 0–5, FK a usuario y expiración posterior a creación.
- `verifyAndConsumeLoginChallenge` bloquea la fila con `FOR UPDATE` dentro de
  la transacción del llamador, deniega desafíos ausentes, consumidos o vencidos,
  cuenta los fallos y consume una sola vez. Devuelve el user ID solo en éxito;
  el servicio que crea la sesión debe hacerlo en esa misma transacción. No
  expone código al cliente ni envía correo.
- PostgreSQL 18.7 ficticio en contenedor efímero, imagen fijada a digest y puerto
  aleatorio ligado a localhost: migración de tres versiones y `prisma generate`
  **PASS**; `pnpm test:integration:coverage` **PASS**, 3 archivos/21 pruebas.
  Casos ejecutados: válido antes de 600 s, exactamente y después del vencimiento,
  cuatro errores y éxito, quinto error y bloqueo posterior, ocho fallos
  concurrentes, carrera éxito/error, consumo único y rollback de transacción.
  Cobertura V8 del módulo: sentencias 100%, ramas 92.85%, funciones 100% y
  líneas 100%. La rama defensiva de resultado vacío de UPDATE no se ejercita
  porque la fila permanece bloqueada.
- Unitarias: `pnpm test` **PASS**, 7 archivos/23 pruebas. `pnpm typecheck`,
  `pnpm lint` y `pnpm format:check` **PASS**. Unit tests e integración reportan
  cobertura por separado; no hay agregación verificada, por lo que G05 global
  sigue **PARTIAL / NO APROBADO**.
- AP101–AP108 tienen evidencia de persistencia/servicio únicamente; siguen
  **NO EJECUTADOS como flujo HTTP completo**. No hay emisión, cuotas de reenvío,
  clave HMAC gestionada, proveedor Resend, sesión parcial ni sesión completa;
  el riesgo residual del correo continúa pendiente de aceptación antes de
  producción.

## Ciclo de sesión y tokens opacos — parcial

- Base `develop`: `7046199c251ac869330463fb1793e17567c324dd`.
  ADR y esquema inicial: `5845f97544b7ee9e90021320777cb8479ef97066`; ajuste de
  expiración/único refresh activo: `300065e70c528c1a2c9b81183863df3e90cb65e7`;
  emisor/validador: `3b63535ceb6ec75ff73aaffc3b41b0bc2567ad12`; rotación:
  `8e46f67`; pruebas: `17e3b27`, `69d80ac`, `0d4407d`, `755bec2` en
  `feature/a04-session-token-lifecycle`.
- ADR `ADR-A04-SESIONES-Y-TOKENS.md`: access/refresh opacos CSPRNG de 256 bits,
  SHA-256 en la base, access de hasta 15 min validado contra PostgreSQL en cada
  acceso, refresh rotatorio y absoluto de 30 días, máximo cinco sesiones con
  reemplazo elegido explícitamente. La DB permite un refresh no consumido por
  sesión y el vencimiento depende de la sesión. Replay revoca sesión/familia.
- El límite de sesión se serializa con bloqueo de fila del usuario; la rotación
  bloquea refresh y sesión. La base guarda solo digests, el access previo se
  invalida al rotar, revocación invalida inmediatamente el access y los
  resúmenes de sesión no incluyen credenciales.
- Una primera corrida detectó que el CHECK de 15 min estaba atado a la creación
  de sesión, no a cada access. Se ajustó `access_issued_at`; migración limpia y
  pruebas posteriores pasaron. Es fallo corregido, no PASS de esa primera
  corrida.
- PostgreSQL 18.7 efímero con imagen fijada por digest, base ficticia y puerto
  loopback: `prisma migrate deploy`, `prisma generate` y `prisma validate`
  **PASS**. `pnpm test:integration:coverage` **PASS**, 7 archivos/32 pruebas;
  integración total V8 separada: 50.4% sentencias, 46.93% ramas, 50% funciones,
  50.21% líneas. Cobertura individual: `session-tokens.ts` 97.82/92.85/100/97.43,
  `session-refresh.ts` 95.83/92.3/100/100 y `opaque-token.ts`
  92.85/83.33/100/92.85 (sentencias/ramas/funciones/líneas).
- `pnpm test:coverage` **PASS**, 8 archivos/25 pruebas; informe unitario
  separado 65.2/60.54/76.66/67.53. `pnpm typecheck`, `pnpm lint` y
  `pnpm format:check` **PASS**. Los reportes unitario/integración no tienen
  agregación compatible verificada; G05 global queda **PARTIAL / NO APROBADO**.
- AP454–AP478: evidencia parcial en servicios/repositorio con PostgreSQL
  sintético, no en HTTP/E2E. LOGIN y emisión de sesión ya se enlazan en una
  transacción; entrega segura, cookies/CSRF web, SecureStore móvil, single-flight en
  clientes, actualización de `last_activity`, rutas de listado/cierre, cambio
  de contraseña y reautenticación no están implementados. Una repetición
  concurrente de refresh se trata como replay; los clientes deben coordinarla.
- No se implementó cleanup/retención de sesiones ni historial refresh expirado;
  procedimiento de borrado de cuenta y revisión legal/operativa siguen
  pendientes. A04 continúa **PARTIAL**.
