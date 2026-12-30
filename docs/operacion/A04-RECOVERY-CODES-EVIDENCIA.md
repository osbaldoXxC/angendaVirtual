# A04 — evidencia parcial de códigos de recuperación

Estado: PARCIAL; el primitivo está implementado y ensayado, pero no existe un
flujo de alta, autenticación de recuperación ni reautenticación cliente.

Base: `d694ba009eefeff9d2c282c8c1dafc5b937ed2fe` (`develop`). Código verificado:
`6712bb9905647a1155a9e7dae6e2402aba300206` (`codex/a04-recovery-codes`).
Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`; pruebas con datos ficticios.

## Contrato y cambios

- ADR: `docs/decisiones/ADR-A04-CODIGOS-RECUPERACION.md`.
- `RecoveryCode` persiste digest SHA-256, estado de consumo/revocación y cuenta;
  migración `20261204000400_recovery_codes`. Borrado/actualización de usuario
  restringidos; digest con formato validado en PostgreSQL.
- 10 códigos Base64URL canónicos de 24 bytes (192 bits), mostrados solo una vez.
- Rotación bloquea la fila del usuario, revoca el conjunto existente e inserta
  diez nuevos dentro de la transacción del caller. Consumo bloquea la fila por
  digest y solo permite un consumo; no autentica ni emite sesiones.

## Ejecución verificable

Entorno: contenedor desechable `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`, puerto efímero en loopback, base `agenda_test`, credencial aleatoria efímera. El contenedor se eliminó al terminar.

- `prisma migrate deploy`: PASS, 5 migraciones aplicadas; incluye la nueva.
- `prisma generate`: PASS.
- `pnpm test:integration:coverage`: PASS, 8 archivos / 35 pruebas. Cobertura del módulo `recovery-code-store.ts`: 95.65% sentencias, 92.85% ramas, 100% funciones y líneas. Casos: diez códigos, persistencia solo de digest, rechazo de identidad/código inválidos, revocación completa, rollback y dos consumos concurrentes del mismo código con un único éxito.
- `pnpm test:coverage`: PASS, 9 archivos / 27 pruebas; módulo criptográfico: 90% sentencias, 83.33% ramas, 100% funciones, 89.28% líneas.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- Cobertura de esta corrida fue reportada separadamente por Vitest: integración 54.12/50.28/56.75/54.12%; unitarias 62.70/57.22/72.97/64.87% (sentencias/ramas/funciones/líneas). La corrida V8 unificada más reciente cubre las métricas actuales; G05 sigue PARTIAL hasta verificar la agregación V8/Istanbul con fixtures en `docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md`.

## Trazabilidad y límites

AP109 (emisión exacta y no persistir texto), AP110 (consumo concurrente), AP88
(código válido) y AP89 (reuso) tienen solo evidencia del componente local; el
flujo completo de identidad/segundo factor y el control de abuso aún no están
implementados, así que no se declaran PASS a nivel de tarea. AP90 sigue
NO EJECUTADO: el procedimiento excepcional continúa deshabilitado.

No ejecutado: alta segura/entrega al usuario, LOGIN o recuperación HTTP,
comprobante de reautenticación por propósito, cuotas de intentos, notificación,
inspección de respuestas/logs como flujo, prueba end-to-end y revisión de riesgo
jurídico. No usar estas funciones desde rutas cliente hasta completar esos
controles. CI aún no se ejecuta en esta rama.

### Carrera consumo-regeneración — evidencia local

Los commits `73c539757e3d54d63b47a38d8636de58043894ed` y
`6ba06dfb0abf23a1531c34916ba1e6bbdd2a2b8e` añadieron y estabilizaron dos
escenarios PostgreSQL sintéticos para AP1132–AP1133: (1) el consumo bloquea el código viejo,
la rotación espera, el consumo confirma y la rotación revoca el conjunto previo;
(2) la rotación mantiene sin confirmar la revocación e inserción, el consumo
queda bloqueado y, al confirmar la rotación, el código viejo se rechaza. Ambos
casos comprueban que quedan exactamente diez códigos activos nuevos y ningún
código anterior activo. Los locks se sincronizan con el estado real de espera de
PostgreSQL; no usan pausas para ordenar la carrera.

En Windows con Node `24.22.3`, PostgreSQL `18.7` desechable y cinco migraciones:
`pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs
apps/backend/tests/recovery-codes.integration.test.ts`: **PASS**, 5 pruebas;
`pnpm typecheck`, `pnpm lint` y `pnpm format:check`: **PASS**. El contenedor se
retiró. AP1132–AP1133 reciben evidencia parcial del componente; no prueban
reautenticación, recuperación HTTP ni habilitan entrega de códigos. A04 sigue
PARTIAL; CI de esta rama aún pendiente.

En el commit final `6ba06dfb0abf23a1531c34916ba1e6bbdd2a2b8e`, la suite unificada
local `pnpm test:coverage:all` también pasó: 21 archivos / 77 pruebas. Cobertura
global V8 actual: 96.97% sentencias, 93.58% ramas, 100% funciones y 98.01%
líneas. G05 sigue PARTIAL por las limitaciones registradas en su evidencia.
