# A04 — Evidencia parcial de identidad de correo

Estado: parcial. Registra el helper puro aprobado en P150; no crea cuentas, no
valida una dirección completa, no reserva unicidad ni permite autenticación.

Commit del helper: `18cd180302ba3d495cdca8ec5f92d5c271deeb54`. Rama local: `codex/a04-email-identity`, derivada
de `develop` en `75a5157fcc804abf13a508fc377014939125b5bd`.

- Función: `normalizeEmailIdentity(localPart, domain)` conserva el local-part
  exacto y convierte solo el dominio a ASCII IDNA/minúsculas con
  `node:url.domainToASCII`.
- Cobertura unitaria: mayúsculas/puntos/`+` y representación Unicode exacta del
  local-part; dominio Unicode a Punycode minúsculo; entradas vacías/dominio
  rechazado. No se normaliza Unicode NFC en local-part.
- Entorno: Node `v24.22.3`, pnpm `11.25.0`; datos exclusivamente sintéticos.
  No se añadió dependencia ni esquema.
- Comando: `pnpm exec vitest run tests/email-identity.test.ts` — PASS, 1 archivo,
  5 pruebas; `pnpm typecheck`, `pnpm lint`, `pnpm format:check` — PASS.
- Regresión global: PostgreSQL 18.7 aislado, cinco migraciones, suite V8
  `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage --maxWorkers=1`
  — PASS, 22 archivos/84 pruebas; statements 97.04%, branches 93.40%,
  funciones 100%, líneas 98.05%.
- Trazabilidad: decisión P150 parcial; A01 aún no asignó un AP de prueba
  específico a normalización. Estos tests no cierran AP, A04 ni ningún gate.

Pendiente: parser y sintaxis aceptada, unicidad concurrente incluyendo cuentas
no verificadas, flujos/rutas y contratos, reenvíos/envío, cambio de correo,
recuperación y reautenticación por propósito. Ver también
`docs/backend/CODIGO-CORREO-Y-RECUPERACION.md` y
`docs/decisiones/ADR-A04-IDENTIDAD-BORRADOR.md`.
