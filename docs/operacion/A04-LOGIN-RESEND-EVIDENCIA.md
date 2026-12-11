# A04 — evidencia local parcial de reenvío LOGIN D2

Estado: PARCIAL. Evidencia de servicio local con PostgreSQL sintético; no
implementa ni demuestra el transporte HTTP o la operación de producción.

Base de trabajo: `dc53267` (esta rama no contiene el cambio D1 integrado luego
en `develop` como `9726321`). `createLoginResendService` exige dependencias
explícitas para admisión y política del primer reenvío; no incluye defaults.
`allowFirstResend` permanece como punto de decisión y no se afirma aquí que la
política esté aprobada. La admisión también es explícita y falla cerrada ante
denegación o error.

El servicio revalida el intento, desafío, cuenta y credencial bajo bloqueo.
Registra reserva durable con unicidad por `challengeId`/`requestId` y reclama
cada evento una sola vez antes de llamar al proveedor: el envío es at-most-once.
El código solo vive en RAM durante la acción; el ledger persiste su digest y el
estado. La rotación no reinicia el contador de fallos ni amplía `expiresAt` del
desafío. Las cuotas demostradas por las pruebas son espera de 120 s y máximo 3
reenvíos en 1800 s por cuenta, compartidas entre desafíos. Reintentos de la
misma acción deben reutilizar el par canónico `challengeId`/`requestId` para
deduplicación de admisión y envío. Una carrera puede consumir la admisión antes
de que la reserva se rechace bajo bloqueo; no implica envío.

Casos AP124–AP130 con evidencia de servicio y persistencia; AP143–AP150,
parciales. No se acredita reentrega: `PROVIDER_ACCEPTED` significa aceptación
por el adaptador, no entrega al buzón. Tampoco se acreditan controles operativos
HTTP o por IP; el servicio recibe IP y delega admisión, pero ello no demuestra
integración de transporte ni configuración de límites real.

Verificación local: Windows, Node `24.22.3`, pnpm `11.25.0`, PostgreSQL
`18.7` sintético en loopback y datos ficticios; 14 migraciones aplicadas.
Vitest `vitest.full-coverage.config.mjs`, `--maxWorkers=1 --coverage`, alcance
`apps/backend/src/login-resend.ts` y filtros para las suites de integración
`login-resend`, `login-start`, `login-challenge` y `complete-login`: 36/36
pruebas en 4 archivos PASS. V8 del alcance: 76/91 sentencias (83.51%), 53/66
ramas (80.30%), 10/10 funciones (100%) y 75/84 líneas (89.28%). `pnpm lint`,
`pnpm typecheck`, `pnpm format:check` y `git diff --check`: PASS.

La primera corrida tuvo 1/36 FAIL: un fixture permitía inmediatamente el
primer reenvío. Se ajustó la política sintética y se añadió una prueba para
estado terminal sin admisión; la corrida final repetida obtuvo 36/36 PASS. No
se deriva de ese fixture una política aprobada del primer reenvío. No se declara
cierre de A04, G05 ni de AP como flujos completos.

## Primer reenvío desde emisión inicial — evidencia final

Con la política del primer reenvío inyectada, el servicio deniega a 119999 ms
sin mutación y admite a 120000 ms. La rotación mantiene el TTL original, sin
reiniciar fallos ni cuotas. La política inyectada de la evidencia anterior no
representa una configuración operativa.

Entorno sintético: Windows, Node `24.22.3`, PostgreSQL `18.7`, datos ficticios;
15 migraciones PASS. Vitest `vitest.full-coverage.config.mjs`,
`--maxWorkers=1 --coverage`, `login-resend.ts` y las suites de integración
`login-resend`, `login-start`, `login-challenge` y `complete-login`: 36/36
pruebas en 4 archivos PASS. V8: 72/85 sentencias (84.70%), 51/63 ramas
(80.95%), 10/10 funciones (100%) y 71/78 líneas (91.02%). `pnpm lint`,
`pnpm typecheck` y `git diff --check`: PASS. La primera comprobación de formato
reportó solo la fuente; se aplicó Prettier y `pnpm format:check` pasó, sin
cambio funcional. Evidencia parcial; no cierra A04, G05 ni los AP como flujos
completos.
