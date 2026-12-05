# A04 — servicio local de registro seguro

Estado: PARTIAL. Corte 2026-12-05; base `16af19534eb21c2c95b39b80c1a13e681b7b689e`,
rama `feature/a04-registro-seguro`. Evidencia correspondiente al commit que
contiene este documento; `git rev-parse HEAD` identifica su SHA final.

Alcance aprobado: registro `{email}`, reenvío `{email}` y verificación
`{email,code,password}`. `createRegistrationService` exige Prisma, parser de
correo, proveedor ficticio, lector local verificado de rangos SHA-1, clave HMAC
y reloj inyectados. No configura red, proveedor real ni listener. El lector
debe comprobar el manifiesto de integridad local; ausencia/error de corpus
rechaza la operación y revierte la transacción. Las pruebas usan únicamente
rangos sintéticos en RAM y no demuestran disponibilidad de un corpus real.

La reserva no conserva contraseña. Tras código válido, consumo, usuario,
agenda propia y credencial Argon2id se confirman en una única transacción. La
agenda propia corresponde a `docs/vigente/01-DOMINIO-Y-DATOS.md`, sección de
cuenta verificada y agenda por propietario. Código inválido no llega al lector
ni al KDF. El lock de reserva serializa verify/resend; se comprueba de nuevo
caducidad después de derivar el hash. Una excepción revierte también consumo,
usuario y agenda. No crea sesión ni desafío LOGIN.

La tabla separada `user_credentials` permite fixtures A03 de usuario sin
credencial. Incluye FK restrictiva, identidad única con collation C, dominio
ASCII en minúsculas y perfil PHC aprobado `m=19456,t=2,p=1`. El correo conserva
local-part exacto. El parser definitivo y conexión HTTP pertenecen a otro
bloque; aquí se prueba la inyección IDNA/case con un parser sintético.

La reconsulta de credencial dentro de `reserveRegistrationIdentity`, después
del lock de reserva, evita reemplazar una reserva consumida y vencida si un
registro observó una consulta de cuenta desactualizada. La regresión simula
esa consulta inicial con un mock de una sola lectura; no fuerza scheduling
concurrente para ese caso. La verificación concurrente sí ejecuta dos
transacciones PostgreSQL y demuestra un único alta.

## Ejecución

Entorno: Windows, Node 24.22.3 y pnpm 11.25.0 del runtime existente; dependencias
del lockfile instalado con `pnpm install --frozen-lockfile --ignore-scripts`.
Prisma 7.10.1. PostgreSQL 18.7, contenedor exclusivo `agenda-backend-registro`,
puerto `127.0.0.1:55434`, datos sintéticos. Imagen autorizada:
`postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`.
Se comprobó inicio del servidor definitivo y `pg_isready` antes de migrar.
No se versionan credenciales, corpus, códigos ni hashes de usuarios.

| Comando | Resultado |
| --- | --- |
| `pnpm --filter @agenda-virtual/backend exec prisma generate` | PASS |
| `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` | PASS, las 12 migraciones sobre base vacía |
| `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/registration-service.integration.test.ts` | PASS, 12 pruebas |
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS |
| `pnpm format:check` | PASS |
| `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage` | PASS, 29 archivos y 142 pruebas |

V8 del conjunto instrumentado: líneas 473/485 (97.52%), funciones 74/75
(98.66%), ramas 306/326 (93.86%), sentencias 513/530 (96.79%). Servicio nuevo:
líneas 97.14%, funciones 100%, ramas 95.23%, sentencias 97.56%. No excluye código
crítico para alcanzar umbral. No constituye agregación global Jest/Istanbul de
clientes ni cierre de I02.

## Trazabilidad y límites

- AP49: PASS local en consumo único y replay; AP72: PASS local en ausencia de
  sesión/desafío LOGIN por verificar. AP84/AP1139 conservan separación de
  propósito en primitivos anteriores; no se declara una nueva prueba HTTP de
  todos los propósitos en este bloque.
- AP483–AP487: evidencia parcial del flujo integrado: contraseña corta,
  frase con espacios, compromiso detectado y lector no disponible; pruebas
  unitarias previas cubren fronteras de 11/12 caracteres y preparación NFC.
- AP1137/AP1138: PASS local para alta vigente, frontera de 24 h y caducidad
  durante comprobación/hash. Fallo de INSERT de credencial se fuerza con
  trigger sintético temporal, verificando rollback de usuario, agenda y
  consumo; se retira el trigger y se comprueba reintento correcto.
- AP109/AP1131: NO EJECUTADO en este flujo; sigue pendiente la entrega segura
  de exactamente diez códigos de recuperación. El contrato verify 204 no
  ofrece canal aprobado para entregarlos. No se amplía ni altera el contrato.
- G01/G02/G03/G04/G07: evidencia del alcance local descrito; G05 PARTIAL por
  agregación de etapas. G06 revisión local sin secretos; auditoría de
  vulnerabilidades de publicación no ejecutada aquí. AWS, legal, dispositivos,
  E2E y producción NO EJECUTADOS.

Persisten límites por cuenta/IP y de nuevas emisiones, mitigación temporal de
enumeración y concurrencia global de KDF; este bloque no inventa políticas.
Fallo del proveedor inicial produce respuesta neutra y conserva la reserva
para reenvío; no prueba entrega ni añade outbox para proveedor real. Los
reenvíos reutilizan cuotas y registro durable del resultado ya implementados.
Sin push, merge, PR, publicación ni datos reales.
