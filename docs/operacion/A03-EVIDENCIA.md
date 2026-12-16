# A03 — Evidencia del primer corte de persistencia

## Verificación de identidad de vínculos — 2026-12-04

Rama local `codex/a03-link-constraint-tests`, base develop
`7017e60c5f99b8e023da82fc057bb8c39a4c4d80`; código probado en
`66af775fad317927047b32e24a292c9983e0844f`. Los intentos de modificar ID o
propietario del vínculo, aun con revisión válida, se rechazan y conservan la
fila original. Un fixture sin agendas ni sesiones verifica que ambas FK del
vínculo impiden modificar los ID de sus cuentas referenciadas (P2003).

Windows, Node 24.22.3, pnpm 11.25.0, Prisma 7.10.1 y PostgreSQL 18.7,
imagen fijada al digest registrado abajo: `prisma migrate deploy` PASS sobre
base vacía (cinco migraciones); `pnpm test:integration` PASS (10 archivos,
47 pruebas); typecheck, lint y formato PASS. Se esperó al fin de inicialización
y al servidor definitivo. Puerto solo en 127.0.0.1, datos ficticios y
contenedor temporal retirado al terminar.

Refuerza las invariantes del ADR; no sustituye AP1086–AP1088 de autorización,
contexto e IDOR ni E2E. A03 sigue PARTIAL, G05/G11 sin cerrar. Sin publicación.

Estado: PARCIAL. La cuenta con identificador UUID y la agenda única por propietario son infraestructura mínima. No existen registro, autenticación ni API de agenda; este corte no demuestra autorización de usuario final ni cierre completo de A03.

## Entorno de prueba

- Node 24.22.3; Prisma y cliente 7.10.1; PostgreSQL 18.7 local, imagen `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`. Solo datos ficticios, puerto ligado a localhost y credenciales efímeras externas a Git.
- `prisma validate`, `prisma migrate dev`, `prisma generate`: PASS sobre la base local aislada.
- `prisma migrate deploy` en una segunda base vacía: PASS; segunda ejecución: ninguna migración pendiente.
- `pnpm test:integration`: seis pruebas PASS con PostgreSQL real: unicidad concurrente, plan de índice, filtro de dueño, FK de dueño inexistente, prohibición de borrado de dueño referenciado y rollback transaccional. El plan fuerza la consideración del índice por el tamaño mínimo de fixtures; no es un benchmark.
- `pg_dump -Fc` y `pg_restore --exit-on-error`: PASS local para un propietario y una agenda ficticios. No prueba RPO/RTO ni restauración en producción.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `docker compose run --build --rm verify`: PASS locales. La imagen de verificación ejecutó `prisma migrate deploy` y las cinco pruebas de integración contra PostgreSQL sintético en una red Docker temporal: PASS, como usuario sin privilegios y con sistema de archivos de solo lectura. Prisma advirtió falta de detección de OpenSSL en la imagen slim; la compatibilidad completa de esa imagen como runtime sigue pendiente de revisión.

## Trazabilidad y seguridad

- AP1083–AP1084: evidencia parcial a nivel de constraint PostgreSQL; alta vía API y autorización aún NO EJECUTADAS.
- AP1085–AP1088: NO EJECUTADAS de extremo a extremo. El filtro por dueño recibe identidad confiable desde el backend; A04 debe verificar sesión y vincularla al contexto autorizado. No aceptar propietario desde el cliente como autoridad.
- AP1150: fixtures ficticios usados. AP1153–AP1155 y G11: NO EJECUTADOS. Las métricas V8 actuales de G05 se registran en `docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md`; el gate sigue PARTIAL hasta verificar agregación compatible V8/Istanbul.
- El lockfile candidato original incluía `effect@3.20.0`, afectado por GHSA-7589-6fvf-x4pw. Se agregó una sustitución acotada a `effect@3.22.1` para `@prisma/config@7.10.1`; la resolución corregida reportó cero advisories en `pnpm audit` y las pruebas anteriores pasaron. La compatibilidad de toda la superficie de Prisma y ARM64 nativo sigue pendiente; no clasificar el aviso original como falso positivo.
- CI define un servicio PostgreSQL local con credenciales de prueba ficticias y ejecuta migración, generación y pruebas de integración. La ejecución de `develop` en `c331681f4f25f2e1c0d028c3095c11217d8cc091` terminó correctamente; no demuestra pruebas de cambios posteriores.

## Restricciones del primer corte (histórico)

Ninguna migración ha sido aplicada a datos reales ni a infraestructura remota. Las migraciones A03 están integradas en `develop`; A04 ya cuenta con primitivos parciales, sin habilitar registro ni acceso cliente. En ese corte estaban pendientes el modelo físico, los contratos, la retención, los permisos y la evidencia de aceptación integral. La aprobación posterior del modelo físico consta en la sección de paridad de T-007. A03 permanece **PARTIAL** y no habilita operaciones de usuario final por sí sola.

## Alcance de cobertura actual

La medición inicial V8 solo de integración descrita aquí fue reemplazada por la suite completa de las fuentes actuales en `docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md`. Esa corrida supera los cuatro umbrales para las 14 fuentes JS/TS existentes; G05 sigue PARTIAL hasta validar agregación V8/Istanbul con fixtures. No hay aún código JS/TS de web/móvil; los escenarios críticos de identidad y AP siguen sujetos a G04.

## Ensayo ARM64 emulado

La imagen de verificación `linux/arm64` se construyó desde la rama integrada `432ca451221b91d5782079d2d94dd9b656817a57` y ejecutó la migración y seis pruebas de integración con cobertura contra PostgreSQL ficticio local: PASS. El proceso ARM64 se ejecutó bajo emulación y PostgreSQL en el host x64, compartiendo una red temporal; ambos contenedores se retiraron al terminar. Los reportes V8 se escribieron en `/tmp/agenda-coverage` mediante `--coverage.reportsDirectory=/tmp/agenda-coverage` porque el sistema de archivos del contenedor es de solo lectura.

Prisma mostró un aviso de detección de OpenSSL en la imagen slim pese a pasar las pruebas. Esta evidencia no demuestra compatibilidad ni rendimiento en hardware ARM64 nativo, ni cierra AP652 o G10.

## Vínculos entre cuentas

El esquema autorizado se implementó en `c27a55070ae63cdfdd0705f92c594303075626d8`. En Windows, Node 24.22.3 y PostgreSQL 18.7 aislado con datos ficticios, `prisma migrate deploy` y `pnpm test:integration` pasaron: 12 pruebas en dos archivos. Las pruebas cubren ambas referencias, unicidad concurrente, múltiples parejas, autorrelación, eliminación restringida, estado y revisión inválidos, revisión monotónica, inmutabilidad y rollback. `pnpm typecheck`, `pnpm lint`, `pnpm format:check` y `pnpm test` también pasaron.

`pg_dump -Fc` y `pg_restore --exit-on-error` restauraron una relación ficticia y su trigger en otra base local; se comprobó la presencia de ambos. Esto no demuestra RPO/RTO. AP1086 y AP1087 tienen evidencia estructural parcial; autenticación, autorización, revocación efectiva y aislamiento de extremo a extremo permanecen NO EJECUTADOS. La tabla por sí sola no concede permisos. G04, G05 y el cierre de A03 siguen pendientes de la evidencia completa.

En otra base ficticia nueva, `prisma migrate deploy` seguido de `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` no detectó diferencias en los elementos representados por Prisma. Esta comparación no verifica por sí sola los CHECK ni el trigger SQL; estos se ejercitaron en las pruebas de integración.

En `6d10aa37421b85ee182513b492bea2394015271c`, una prueba PostgreSQL adicional creó tres usuarios ficticios: una cuenta con agenda propia y dos vínculos como asistente. La búsqueda acotada encontró su agenda con su identidad técnica y no con las de los dos propietarios; las 13 pruebas de integración pasaron. Esto amplía la evidencia estructural de AP1086/AP1087, pero no prueba identidad autenticada, permisos, caché ni revocación y no convierte esos casos en PASS de extremo a extremo.

## Evaluación local de OpenSSL en Trixie

El 4 de diciembre de 2026 se evaluó, sin modificar el Dockerfile del proyecto, `node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4` en Linux amd64. La imagen traía `libssl3t64` 3.5.9 y Node informaba OpenSSL 3.5.9; se actualizó únicamente la biblioteca del sistema a `3.5.10-1~deb13u1` en una imagen descartable. Desde el código `97c72fab5d5dc4d5188fe1b02ab03437f8e2060a`, la generación de Prisma, las dos migraciones y las 12 pruebas de integración pasaron sin el aviso de detección de OpenSSL, con PostgreSQL ficticio y el contenedor de pruebas sin privilegios, con sistema de archivos de solo lectura y capacidades eliminadas.

Debian indica que 3.5.10 corrige CVE-2026-84786 en Trixie; Bookworm seguía afectado. También aclara que CVE-2026-121482 no afecta al OpenSSL 3.0 de Bookworm por ausencia del código vulnerable, corrigiendo la interpretación previa de la rama local experimental. Fuentes: https://security-tracker.debian.org/tracker/CVE-2026-84786 y https://security-tracker.debian.org/tracker/CVE-2026-121482.

La prueba no valida todos los paquetes de la imagen ni ARM64; el intento de construir `linux/arm64` con Docker Desktop terminó en `exec format error` al ejecutar `/bin/sh`, antes de instalar paquetes o probar Prisma. No había emulación funcional para ese intento. El OpenSSL incorporado en Node 3.5.9 no se actualiza al instalar la biblioteca del sistema. Su exposición y los avisos restantes requieren evaluación separada. La imagen candidata no está integrada ni aprobada como runtime; esta evidencia no cierra G06 ni autoriza publicación.

## Restauración con vínculo relacional

Base de esquema: `c27a55070ae63cdfdd0705f92c594303075626d8`; entorno observado
en `develop` `cc65b762f745e712dc254431650e2c6a65f44f12`. PostgreSQL 18.7
desechable, imagen fijada por digest, credencial aleatoria y puerto loopback
efímero; sin datos reales.

- `prisma migrate deploy`: PASS, 5 migraciones aplicadas en base vacía.
- Se crearon dos usuarios ficticios, una agenda del propietario y un vínculo
  activo propietario/asistente; `pg_dump -Fc`: PASS.
- `pg_restore --exit-on-error` a una segunda base vacía: PASS. Conteos verificados
  después de restaurar: 2 usuarios, 1 agenda y 1 vínculo.
- El contenedor y el archivo de respaldo temporal se eliminaron al finalizar.

Esto amplía la evidencia local de restauración relacional; no demuestra RPO/RTO,
backups externos, operación, ni acceso autorizado por API. AP1083–AP1088 siguen
parciales o NO EJECUTADOS como flujos de usuario; G05 y G11 no se aprueban con
este ensayo.

## T-007 — contraste del modelo integrado en PostgreSQL ARM64

Base integrada `8534ee3`. Host Windows con Node 24.22.3 y pnpm 11.25.0.
Se levantó PostgreSQL 18.7 con el digest fijado en `verify.yml`, plataforma
`linux/arm64` (`uname -m` devolvió `aarch64`) emulada desde un host x86_64,
base `agenda_test`, puerto loopback efímero y datos ficticios. Prisma se
ejecutó en el host Windows.

| Comprobación | Resultado |
|---|---|
| `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` | PASS, 74 migraciones en una base vacía. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | FAIL como comprobación de paridad, código 2. La comparación de solo lectura mostró diferencias en 33 tablas, incluidas 47 bajas de claves foráneas y 15 renombres de índices o restricciones. |
| `pnpm test:integration apps/backend/tests/persistence.integration.test.ts apps/backend/tests/links.integration.test.ts` | PASS, 14 de 14. |
| `pg_dump -Fc` y `pg_restore --exit-on-error` en otra base vacía | PASS, con dos usuarios, una agenda y un vínculo restaurados. |

Las migraciones crean relaciones que no están representadas de la misma forma
en Prisma. Por ejemplo, la comparación quitaría la referencia de serie civil
a agenda por `(calendar_id, owner_id)`, la de alta delegada a vínculo por
`(owner_id, assistant_id)` y la de cita con hora a modalidad por
`(custom_modality_id, owner_id)`. El ensayo dejó intactas esas relaciones y
retiró el contenedor con sus bases y la copia sintética al terminar.

En el catálogo de PostgreSQL, `relrowsecurity` fue falso en `users`, `calendars`,
`owner_assistant_links`, `timed_appointments`, `civil_appointments` y
`appointment_comment_revisions`. El aislamiento en la API depende del backend
y del ámbito que usa al consultar. Las FK compuestas conservan el ámbito entre
filas relacionadas. Las revisiones de comentario lo heredan del comentario
padre.

AP1083 y AP1084 tienen evidencia de unicidad en PostgreSQL. AP1086 y AP1087
tienen evidencia estructural de agenda propia y dos vínculos, y AP1088 tiene
evidencia de filtrado por propietario en repositorio. AP1085 y la verificación
de autorización de extremo a extremo para AP1083–AP1088 quedan pendientes en
el alcance de este ensayo. La restauración fue estructural y aislada. G11
sigue pendiente de reconciliación y medición de RPO/RTO en el entorno aplicable.

## T-007 — paridad tras corregir el esquema Prisma

Código y pruebas en `53d9291`. La incorporación de `4bc7cec` en `b19379a`
conserva los mismos archivos de persistencia. Se usó el entorno Windows y
PostgreSQL 18.7 del ensayo anterior, con bases efímeras en loopback, datos
ficticios y el mismo digest de imagen en ambas arquitecturas.

| Comprobación | Resultado |
|---|---|
| `pnpm --filter @agenda-virtual/backend exec prisma validate` y `generate` | PASS con Prisma 7.10.1. |
| `prisma migrate deploy` y `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` desde el backend | PASS en ARM64 emulado. 74 migraciones sin cambios y código 0. Ninguna baja o renombre propuesto. |
| `pnpm test:integration apps/backend/tests/persistence.integration.test.ts apps/backend/tests/links.integration.test.ts` | PASS en ARM64 emulado, 17 de 17. |
| `pnpm test:integration --no-file-parallelism` | PASS en AMD64, 157 de 157 en 22 archivos. |
| `pg_dump -Fc`, `pg_restore --exit-on-error` en otra base y repetición de `migrate diff` | PASS en ARM64. Dos usuarios, una agenda, un vínculo y código 0 tras restaurar. |
| Consulta de `pg_constraint` en el esquema público restaurado | PASS, 125 FK validadas. La FK `civil_series_current_revision_fkey` conserva `condeferrable` y `condeferred`. |

Los casos nuevos crean una serie y su revisión en una transacción, adelantan
la comprobación de la FK diferida mediante `SET CONSTRAINTS` y leen la revisión
desde Prisma. El ensayo rechaza la agenda de otra cuenta (AP1088, capa de
persistencia). Para AP1085 acepta la categoría del propietario y rechaza la
de otra cuenta con el mismo nombre. Se comprueba el error `P2003` en cada
inserción inválida y se verifica la reversión de las escrituras de prueba.

La paridad anterior queda resuelta para los elementos que Prisma compara.
Las pruebas de persistencia aportan evidencia parcial para AP1083–AP1088.
La autorización por API, la privacidad de las categorías y el cambio de
contexto completo requieren pruebas de sus recorridos. El usuario aprobó el modelo
físico existente el 2026-12-15 en [A03.02](../decisiones/ADR-A03-PROPUESTA.md).
Permanecen pendientes la retención residual, los contratos de API y la
demostración de reconciliación y RPO/RTO de G11.

El [procedimiento de recuperación](RECUPERACION-PUNTUAL-Y-STAGING.md)
requiere una fuente durable independiente para contrastar las revocaciones y
bajas posteriores al punto restaurado. Su diseño está pendiente. La copia
sintética por sí sola no contiene esos cambios. El ensayo terminó con la base
aislada y se retiró el contenedor sin conectar usuarios ni reproducir avisos.
