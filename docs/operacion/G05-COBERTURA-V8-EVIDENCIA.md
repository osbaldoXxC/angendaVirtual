# G05 — medición unificada V8 del código actual

Estado local: PASS para las fuentes JavaScript/TypeScript existentes; CI del
cambio aún pendiente. Esta medición no certifica criterios críticos de G04 ni
la finalización de tareas con flujos ausentes.

Base: `87fec47a28e23c6d6a3c756c90d5ee4921207a5e` (`develop`). Configuración y
script: `5cf6b843eafc58cbcab49cd7e4f99ebe1d50a1da` (`codex/a04-unified-coverage`).
Node `v24.22.3`, pnpm `11.25.0`, Vitest `5.1.1`, cobertura V8; Prisma `7.10.1`;
PostgreSQL `18.7` desechable con digest fijado, puerto loopback efímero y datos
ficticios.

## Alcance y resultado

`pnpm test:coverage:all` corre en una sesión V8 los tests TypeScript y MJS de
raíz y todas las integraciones de backend. La configuración de cobertura incluye
las fuentes de `apps/` y `packages/`, sin pruebas, configuraciones ni tipos.
En este SHA hay 14 fuentes de aplicación, todas bajo `apps/backend/src`; web,
móvil y shared solo tienen manifiestos sin código JS/TS. No se agregan reportes
de proveedores diferentes ni se duplica una fuente.

- Prisma `migrate deploy` y `generate`: PASS, 5 migraciones.
- `pnpm test:coverage:all`: PASS, 19 archivos / 69 pruebas.
- Global V8: sentencias 96.92% (315/325), ramas 93.51% (173/185), funciones
  100% (41/41), líneas 97.97% (291/297). Las cuatro métricas superan 80%.
- Inspección de `coverage/coverage-summary.json`: 14 rutas de fuente incluidas,
  entre ellas `calendar-repository.ts` y `session-revocation.ts`; no se omitieron
  fuentes sin pruebas.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.

El alcance de esta medición se limita al código existente. No hay fuentes Expo ni
reporte Jest/Istanbul que combinar; esa agregación y sus fixtures conocidos se
deben verificar cuando aparezcan fuentes móviles. No es evidencia de WCAG,
seguridad legal, HTTP/E2E, recuperación operativa ni criterios AP aún ausentes.
