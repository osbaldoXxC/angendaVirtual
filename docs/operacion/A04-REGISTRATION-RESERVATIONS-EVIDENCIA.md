# A04 — evidencia de reservas de registro

## Consumidor: carreras y errores internos — 2026-12-04

Pruebas `817781ae2f33a07ad6f41de00c4d744ce5b2894c`, misma rama y base.
Se ejecutaron los tres pendientes señalados en el corte de consumo único:
correcto contra quinto fallo concurrente, clave HMAC inválida sin mutación y
caducidad del consumo mientras espera el lock. En este último, el código/digest/
ID/clave coinciden; el rechazo no puede atribuirse a un digest ficticio. Se
confirma bloqueo por PID del holder, se avanza a expiración y se exige false
con fila íntegra. También se prueba entrada no canónica como incumplimiento
interno sin mutación; no define parsing/normalización ni respuesta HTTP.

Carrera correcto/quinto fallo admite únicamente dos estados serializables:
correcto gana con cuatro fallos y consumed_at fijado, o fallo gana con cinco
intentos y consumed_at nulo. En ambos casos el correcto posterior es rechazado.
Promise.all no fuerza ambos órdenes; no se declara cobertura determinista de
los dos. Revisión independiente sin falso positivo identificado.

Windows/Node 24.22.3/pnpm 11.25.0/Prisma 7.10.1/PostgreSQL 18.7 con digest
fijado, siete migraciones y datos ficticios. `pnpm test:integration` PASS:
12 archivos/62 pruebas. Typecheck/lint/formato/diff PASS. Commit tests:
103 altas+bajas. Contenedor temporal retirado; puerto solo loopback.
Sin nueva cobertura global, CI, push/PR/merge. A04 continúa PARTIAL.

Siguiente servicio de reenvíos bloqueado por precisiones de P150 aún sin
respuesta: rotación dentro del mismo desafío y vencimiento original, primera
espera desde emisión, frontera exacta de ventana y persistencia de cuotas por
identidad tras reemplazo. Propuesta enviada al usuario; no se aplica por silencio.
La autorización del contrato seguro de contraseña también sigue pendiente.

## Consumo único y bloqueo de intentos — 2026-12-04

Código `63eed611d7f50b49ac04cbff6f1220beda2152a0`, misma rama/base. Séptima
migración añade consumed_at con fecha finita dentro de vigencia y guard contra
reinicio/cambio de consumo. La consulta excluye filas consumidas. El consumidor
usa el HMAC existente con código canónico interno, cinco fallos acumulados y
hora única capturada después del lock. Se mantiene dentro de la transacción
del llamador para poder revertirse si falla cualquier paso posterior aprobado.

Revisión independiente: sin contradicción para este primitivo; no decide el
parser/normalización de códigos HTTP ni el contrato de credenciales. Un true
solo acredita consumo del desafío dentro de la transacción, no cuenta/sesión.
Clave HMAC inválida provoca error, no aceptación. No conectar al adaptador HTTP
hasta resolver el vínculo seguro de contraseña, cuotas y servicio completo.

Windows/Node 24.22.3/pnpm 11.25.0/Prisma 7.10.1/PostgreSQL 18.7 fijado,
base vacía local y siete migraciones validate/deploy/generate PASS. Puerto
loopback y servidor final comprobados; datos ficticios; contenedor retirado.
Integración: 12 archivos/59 pruebas PASS. Base: 13 archivos/41 pruebas PASS.
Typecheck/lint/formato/diff PASS. Commit de 189 altas+bajas.

Casos nuevos PASS: dos consumos correctos concurrentes producen solo un true;
no se puede borrar consumo; cinco fallos concurrentes acumulan exactamente cinco
y bloquean el correcto; vencimiento exacto no modifica fila; rollback posterior
restaura reserva completa, que puede consumirse una vez antes de vencer.
Evidencia parcial AP49/AP83/AP85/AP1137/AP1138. Correcto contra quinto fallo
concurrente, clave inválida sin mutación y consumo durante espera de lock quedan
NO EJECUTADOS en este corte. La lectura tras lock sí tiene evidencia anterior,
pero no se atribuye automáticamente al consumidor nuevo.

A04/G04/G05 siguen PARTIAL: faltan cuotas, cuentas, correo, parser y flujo
seguro HTTP; no hay cobertura global ni CI de este SHA. Sin push/PR/merge.

## Esperas y rollback del competidor — 2026-12-04

Pruebas en `8ea094c37476ea4e643ff00539d8ad710fdafae1`, misma rama. Se cierran
los dos casos pendientes de espera/rollback que se enumeran en el corte previo.
El subagente revisor comprobó sincronización por pg_blocking_pids con el PID
del holder específico. Consumidor con pool de una conexión; falla la prueba
si cambia la conexión y no puede verificar el bloqueo, sin aceptar un falso PASS.

Tres casos PASS: lectura vence mientras espera FOR UPDATE y conserva fila
íntegra; sustitución vence durante el lock y crea nueva reserva en la frontera;
inserción de competidor no confirmada bloquea el INSERT, luego rollback permite
crear. Se verifica una sola fila nueva, fecha servidor controlada y vínculo de
ID/código devuelto con el digest almacenado. finally libera holder y drena ambas
operaciones; fixtures por identidad sintética única y limpieza al terminar.

Windows/Node 24.22.3/pnpm 11.25.0, PostgreSQL 18.7 local con digest fijado y
seis migraciones: suite integración inicial 12 archivos/56 pruebas PASS. Tras
reforzar invariancia de fila y digest, archivo específico 3 pruebas PASS;
typecheck/lint/formato/diff PASS. Solo tests, commit de 146 líneas. Contenedor
temporal retirado; puerto loopback y servidor final comprobados.

Los casos amplían evidencia parcial AP1137/AP1138/P150 bajo concurrencia. No
prueban consumo de código, cuotas, vínculo con cuentas ni registro HTTP seguro.
Sin nueva cobertura global, CI, push/PR/merge; A04 sigue PARTIAL.

## Creación/reemplazo transaccional — 2026-12-04

Código `e5c704d68385edf1b63659ac0f00659862764363`, misma rama y base.
`reserveRegistrationIdentity` usa transacción propia, bloqueo de fila y hora
evaluada después del bloqueo. No reutiliza la consulta de reserva viva para
decidir reemplazo: una reserva agotada vigente debe permanecer ocupada.
Devuelve código únicamente al ganar INSERT y después del commit; los duplicados
solo reciben estado interno reserved sin código. No se conecta a HTTP ni correo.

PostgreSQL 18.7 aislado con seis migraciones, Node 24.22.3/pnpm 11.25.0;
SHOW transaction_isolation devolvió read committed. Solo datos ficticios,
servidor definitivo y puerto loopback verificados; contenedor retirado.
`pnpm test:integration`: PASS, 11 archivos/53 pruebas. Typecheck/lint/formato
y diff PASS. Commit funcional de 143 altas+bajas; sin push/PR/merge.

Nuevos casos PASS: creación simultánea entrega un solo código verificable con
su ID/HMAC; duplicado agotado antes de vencer conserva toda la fila; fallo HMAC
tras borrado de reserva vencida revierte el borrado; dos reemplazos concurrentes
a las 24 h exactas generan una sola nueva reserva/código con vigencia nueva.
Esto amplía evidencia parcial AP1137/AP1138 y decisiones P150, no el registro
completo. Espera real de lock con vencimiento durante la espera y conflicto
con inserción concurrente que termine en rollback: NO EJECUTADOS en este corte.

No autoriza nuevas emisiones/reenvíos ni reinicia cuotas: aún no existe su
almacenamiento durable por identidad. El servicio completo deberá comprobar
cuentas existentes, cuotas y propiedad de credencial antes de cualquier envío
o activación. A04 sigue PARTIAL; CI y cobertura global de este SHA NO EJECUTADOS.

Rama local `codex/a04-registration-reservations`, base develop
`7017e60c5f99b8e023da82fc057bb8c39a4c4d80`. Esquema/constraints probados en
`acc23042a2e205c4079fb13f5e42e180265faa10`; consulta de reserva vigente probada
en `b02c20916a071c7dfb839b67bdf4e561916a88e9`. Fecha: 2026-12-04.

Revisión independiente `session_review_now`: sin contradicción para persistencia
aislada; confirmó límites de DELETE/reinsert, rotación sin cuotas y ausencia de
consumo/liberación. Decisión en ADR-A04-RESERVAS-REGISTRO. No hay cambios de
contrato HTTP ni conexión con la rama HTTP no integrada.

Windows, Node 24.22.3/pnpm 11.25.0, Prisma 7.10.1, PostgreSQL 18.7 con digest
`sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`.
Base vacía y datos ficticios, puerto 127.0.0.1; servidor final comprobado tras
inicialización, contenedor retirado al terminar.

- Prisma validate, seis migraciones deploy y generate: PASS.
- Tras esquema: integración 11 archivos/49 pruebas PASS y base 13/41 PASS.
- Tras consulta: integración 11 archivos/50 pruebas PASS.
- Typecheck/lint/formato y diff: PASS.
- Commits funcionales de 156 y 57 altas+bajas; sin excepción al límite 200.

Casos nuevos: duplicado concurrente P2002, local-part con distinta capitalización
independiente, ausencia de cuenta creada, digest/intentos/dominio/TTL inválidos,
identidad inmutable, intentos conservados al cambiar digest. AP1137/AP1138:
consulta de reserva válida antes de vencer, inválida a las 24 h exactas y
después sin job de limpieza; cinco intentos bloquean y reloj inválido se rechaza.
Estos AP tienen evidencia parcial del primitivo, no del flujo de registro.

No demuestra cuotas/reenvíos, parser, consumo, reserva liberada, propiedad de
contraseña, correo o sesiones; no mide cobertura global. Prueba de espera real
durante el lock de esta consulta NO EJECUTADA. A04/G04/G05 siguen PARTIAL; CI de
estos SHA NO EJECUTADO. Sin push/PR/merge ni datos reales.
