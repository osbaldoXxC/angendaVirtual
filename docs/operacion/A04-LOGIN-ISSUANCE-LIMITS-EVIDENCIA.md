# A04 — evidencia parcial de límites de emisión LOGIN

Estado: PARCIAL. Servicio local con PostgreSQL sintético; no implementa ruta
HTTP ni demuestra operación de producción.

Base `develop`: `56dbe35`. `createLoginStartService` y
`login-issuance-quota.ts` revalidan la credencial bajo bloqueo y reservan la
cuota junto con la creación del desafío en una transacción PostgreSQL. Orden
de locks: IP y luego cuenta. La IP se canonicaliza y se persiste como digest
HMAC con clave separada de la clave de código.

Cuotas aplicadas: cinco nuevas emisiones por cuenta/1800 s, 20 por IP/900 s y
60 por IP/3600 s. El registro histórico con IP `NULL` se cuenta contra cada IP
hasta que sale de la ventana aplicable, de forma conservadora. El gate de
admisión previo es una dependencia separada; esta evidencia no demuestra un
endpoint HTTP ni configuración operativa de ese gate.

Entorno sintético: Windows, Node `24.22.3`, PostgreSQL `18.7`, datos ficticios;
`prisma migrate deploy`: 16 migraciones PASS. Vitest con configuración full,
`--maxWorkers=1 --coverage`, inclusiones `login-start.ts` y
`login-issuance-quota.ts`, suites de integración `login-start` y
`login-resend`: 25/25 pruebas PASS. Corrida final adicional de
`login-start`: 17 pruebas PASS; aísla el límite 60/h usando 19 filas recientes
y 41 anteriores.

V8 `login-start.ts`: 55/61 sentencias (90.16%), 28/35 ramas (80%), 3/3
funciones (100%) y 50/55 líneas (90.91%). Helper `login-issuance-quota.ts`:
23/23 sentencias, 12/12 ramas, 4/4 funciones y 20/20 líneas (100%). Verificación
de `pnpm lint`, `pnpm typecheck`, `pnpm format:check` y `git diff --check`: PASS.
Las corridas finales corrigieron un fixture histórico que interfería y la sintaxis
de inclusión de cobertura; no se les atribuyen resultados distintos a los
indicados.

La cuota DB acompaña la emisión atómicamente en este servicio. No acredita
controles completos contra enumeración/abuso distribuido, la integración HTTP,
entrega real ni producción; no cierra A04 o G05.
