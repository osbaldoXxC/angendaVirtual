# A04 — Evidencia parcial de código de verificación de registro

Estado: parcial. Implementa y prueba las funciones criptográficas puras del
código aprobado; no guarda desafíos, no envía correo y no concede acceso.

Commit del helper en esta rama: `f89e4f8`. Rama:
`codex/a04-registration-code-p150`, derivada de `develop`
`4e22e45301bda68f2d4dc4588dd56bc890de9078`.

- Generación con `node:crypto.randomInt`: ocho caracteres del alfabeto A–Z/2–9
  (incluye I y O conforme a la decisión de registro).
- Digest HMAC-SHA256 enlazado a UUID de desafío y al propósito `REGISTRATION`;
  verificación de formato y comparación de digest de longitud fija con
  `timingSafeEqual`. Clave requerida de al menos 32 bytes.
- Pruebas sintéticas: alfabeto/longitud, código correcto, código/ID erróneos,
  digest separado de LOGIN, símbolos no admitidos y clave débil.
- Node `v24.22.3`, pnpm `11.25.0`; sin dependencias nuevas ni datos personales.
- `pnpm exec vitest run tests/registration-code.test.ts`: PASS, 1 archivo/3
  pruebas. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- Regresión global sobre PostgreSQL 18.7 aislado, cinco migraciones:
  `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage --maxWorkers=1`
  — PASS, 23 archivos/87 pruebas; statements 97.20%, branches 93.75%,
  funciones 100%, líneas 98.17%.
- Trazabilidad: decisión P150 parcial. A01 no asignó AP específico a este
  helper; estas pruebas no cierran AP, A04 ni gates.

Pendiente: persistencia del desafío, vigencia/5 intentos/reenvíos atómicos,
rotación y retry, unicidad de identidades no verificadas, contrato HTTP, correo,
cookies/CSRF/móvil, revisión de riesgo y E2E.
