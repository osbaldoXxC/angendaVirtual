# A04 — evidencia de reservas de registro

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
