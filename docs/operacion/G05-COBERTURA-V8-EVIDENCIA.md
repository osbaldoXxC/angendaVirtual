# G05 — medición unificada V8 del código actual

## Medición real vinculada a fuentes — 2026-12-04

Implementación `3edb74a9e70360b248281864c4bf5a09bc73be92`, conexión del job
quality en `e14692755d5326af7ab423b49a9e60d6b2dc058f`, rama local
`codex/g05-source-snapshot` desde develop `7017e60`.
`node experiments/coverage-v8.mjs` toma snapshot, invoca Vitest con Node sin
shell, configuración full-coverage y un worker, y usa carpeta temporal exclusiva
para el reporte. Si falla la ejecución no publica un reporte nuevo. Valida el
mapa de archivos, correspondencia clave/path, mapas/contadores, inventario
global exacto y snapshot final. Conserva mapas y contadores originales; añade
provider, raíz, SHA, digests de fuentes y SHA-256 de los bytes del reporte.
El temporal se retira en finally; salida local ignorada:
`coverage/verified-v8.json`. El callback del recolector es código confiable;
el nombre de proveedor por sí solo no prueba qué instrumento se ejecutó.

Windows, Node 24.22.3/pnpm 11.25.0/Prisma 7.10.1, PostgreSQL 18.7 temporal
con el digest registrado abajo, cinco migraciones PASS y datos ficticios.
Corrida real del comando en `3edb74a`: PASS, 24 archivos/92 pruebas, 17 fuentes.
V8: sentencias 348/358 (97.20%), ramas 195/208 (93.75%), funciones 48/48
(100%), líneas 322/328 (98.17%). Snapshot antes/después coincide con ese SHA.
Contenedor retirado. Pruebas unitarias previas: 14 archivos/46 PASS con un
worker; typecheck/lint/formato PASS. Commit funcional: 144 altas+bajas.

La configuración CI ahora llama al comando probado, pero su ejecución remota
en estos SHA NO EJECUTADA (sin push/PR). No inferir PASS de CI ni agregación
global V8/Jest. El recolector actual exige inventario completo por medición;
no sustituye el contrato del agregador de múltiples reportes parciales. Falta
runner/reporte Jest/Istanbul real y matriz AP763. No impone umbrales ni declara
G05 PASS: valida procedencia básica y estructura, no escenarios críticos.
Continúan los límites de Git/symlinks registrados abajo. A03/A04 permanecen
PARTIAL; ninguna de estas ramas locales está integrada en develop.

## Revalidación después de medición — 2026-12-04

Código en `64359bc0d1f7c9129f8c016aed9ddb4e9e9ac29c`, misma rama local de
manifiesto. `verifyCoverageSnapshot(before)` captura de nuevo y exige igualdad
exacta de raíz, revisión e inventario/hash de fuentes. Rechaza un cambio de
fuentes aunque luego se confirme en Git. El subagente de revisión encontró
que archivos ignorados como `apps/backend/dist/unvisited.js` podían entrar a
Vitest sin figurar en el manifiesto; ahora se rechazan conservadoramente rutas
ignoradas de apps/packages salvo node_modules. También se exige limpieza del
repositorio completo, incluyendo configuración y tests, no solo de apps/packages.

Pruebas nuevas de comparación antes/después, cambio de SHA/hash, archivo
ignorado y configuración sin confirmar PASS. Typecheck/lint/formato PASS.
Una corrida completa agotó el límite de 5 s de una prueba de Git temporal
(6.267 s). Sin aumentar el timeout ni omitir comprobaciones,
`pnpm test --maxWorkers=1` PASS: 14 archivos/45 pruebas. Esta configuración de
ejecución reduce contención local; no se afirma PASS del comando paralelo.
Captura y revalidación real en ese SHA PASS: 17 fuentes sin cambios.

Limitaciones de revisión conservadas: no verifica worktrees manipulados con
flags Git assume-unchanged/skip-worktree ni ancestros symlink. No es una firma
ni una prueba criptográfica del proceso de instrumentación; aún falta conectar
el ciclo antes/después con los reportes/CI y obtener Jest/Istanbul real.
G05 sigue PARTIAL y estos commits no están integrados en develop.

## Generación de manifiesto de fuentes — 2026-12-04

Rama local `codex/g05-source-snapshot`, base develop `7017e60`, cambio
`c577469b0d481892b3b6cbc3a24b02c6a5b7c414`. El comando
`node experiments/coverage-source-snapshot.mjs` emite JSON con raíz, SHA y
SHA-256 por fuente versionada de aplicación. Reutiliza include/exclude de
`coverage.config.mjs`; incluye fuentes no importadas por pruebas. Rechaza raíz
distinta a la del repositorio, fuentes no regulares, árbol apps/packages sucio
(incluidos archivos nuevos) y cambio de revisión durante la captura. No cambia
Git ni genera archivos dentro de la aplicación. Usa solo Node y Git existentes.

En Windows, Node 24.22.3/pnpm 11.25.0: captura real PASS, 17 fuentes backend en
la base indicada; pruebas en repositorios Git temporales PASS, comparan hashes
exactos, exclusión de tests/config/tipos y rechazo de fuentes modificadas,
staged, no versionadas o eliminadas. `pnpm test`: 14 archivos/43 pruebas PASS;
typecheck/lint/formato PASS. No se ejecutó cobertura global ni PostgreSQL para
este cambio de herramienta. Commit funcional de 153 líneas, sin dependencias.

Es un manifiesto de entrada, no prueba de que un reporte corresponda a esas
fuentes: falta capturar/comparar antes y después de cada instrumentación y
conectar sidecars/reportes a CI. No hay reporte Jest/Istanbul real ni cierre
AP756–AP763. G05 sigue PARTIAL. Sin push, merge ni ejecución de CI de este SHA.

Estado del gate: PARTIAL / NO APROBADO. La medición V8 de las fuentes actuales
supera los umbrales, pero el gate global exige verificar la agregación V8/Istanbul
con fixtures compatibles antes de declararlo PASS. Esta medición no certifica
criterios críticos de G04 ni la finalización de tareas con flujos ausentes.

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
de proveedores diferentes ni se duplica una fuente. Por eso el resultado mide
las fuentes actuales, pero no verifica la futura agregación V8/Istanbul requerida
por el gate.

- Prisma `migrate deploy` y `generate`: PASS, 5 migraciones.
- `pnpm test:coverage:all`: PASS, 19 archivos / 69 pruebas.
- Global V8: sentencias 96.92% (315/325), ramas 93.51% (173/185), funciones
  100% (41/41), líneas 97.97% (291/297). Las cuatro métricas superan 80%.
- Inspección de `coverage/coverage-summary.json`: 14 rutas de fuente incluidas,
  entre ellas `calendar-repository.ts` y `session-revocation.ts`; no se omitieron
  fuentes sin pruebas.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- CI del PR #32, commit `47722d027b340c6b1802b7e53b77a95271f2aec1`: jobs `quality`
  y `windows-security` PASS.

El alcance de esta medición se limita al código existente. No hay fuentes Expo ni
reporte Jest/Istanbul que combinar; esa agregación y sus fixtures conocidos se
deben verificar cuando aparezcan fuentes móviles. No es evidencia de WCAG,
seguridad legal, HTTP/E2E, recuperación operativa ni criterios AP aún ausentes.

## Corrida local posterior — 2026-12-04

En `e285c9bd122d67c77f6a22143e13c835f1a37b95` se volvió a ejecutar la suite
unificada, después de añadir `password-credential.ts`. El archivo
`coverage/coverage-summary.json` contabilizó las 15 fuentes actuales, sin
duplicados ni fuentes omitidas: sentencias 96.97% (321/331), ramas 93.58%
(175/187), funciones 100% (42/42), líneas 98.01% (297/303). La ejecución local
pasó 20 archivos y 72 pruebas con PostgreSQL 18.7 desechable, cinco migraciones
aplicadas y datos ficticios; typecheck, lint y formato también pasaron.

Esta corrida no cambia el estado del gate: aún faltan fixtures que validen
agregación compatible V8/Istanbul y la regla de fuentes compartidas, por lo que
G05 sigue PARTIAL / NO APROBADO. CI de PR #32 corresponde a su SHA y no se
atribuye a este commit.

## Agregador estricto y fixtures — 2026-12-04

Base `develop`: `44fdb500dcc61fa5ece56b84978cf14053dc6596`. Cambios en
`f1631ca58522928df0a1a6202e12fd05d2b880a6` (rama
`codex/g05-coverage-aggregator`). `coverage.config.mjs` añade el reporter `json`
para conservar el mapa completo por archivo; `json-summary` por sí solo no
contiene elementos para deduplicar. `experiments/coverage-aggregate.mjs` une
sentencias, funciones, ramas y líneas por fuente y elemento únicos, tras exigir
misma revisión, manifiesto SHA-256, rutas dentro de raíz y mapas compatibles.
Combina cobertura compartida con OR por elemento; nunca suma denominadores ni
promedia porcentajes. Ante fuente esperada ausente, mapa distinto, contador
inválido, ruta fuera de raíz o denominador vacío, falla cerrado.

`tests/coverage-aggregate.test.ts`: 3 pruebas con fixtures conocidos **PASS**:
fuente compartida ejecutada parcialmente en ambos proveedores, fuente exclusiva
por proveedor, denominadores no duplicados, mismatch de mapas/source maps,
revisión/manifiesto diferente, fuentes omitidas, path escape y contador inválido.
Con `coverage/coverage-final.json` real de Vitest V8 y un espejo sintético de
Istanbul derivado del mismo mapa, el agregador devolvió 321/331 sentencias,
175/187 ramas, 42/42 funciones y 297/303 líneas, igual a la corrida V8.

Verificación local en Node `24.22.3`: `pnpm test:coverage:all` **PASS** (21
archivos / 75 pruebas; PostgreSQL 18.7 temporal, 5 migraciones); typecheck,
lint y formato **PASS**. Las métricas actuales se mantienen en 96.97% sentencias,
93.58% ramas, 100% funciones y 98.01% líneas.

G05 aún **PARTIAL / NO APROBADO**: el espejo es sintético, no un reporte Jest
real; todavía no hay fuentes web/móvil ni salida Istanbul móvil en el repositorio,
el sidecar de SHA/manifiesto y la agregación no están conectados a CI, y AP763
requiere una matriz completa de escenarios críticos. No se atribuye compatibilidad
real V8/Jest ni se marca AP756–AP763 como aprobados por estas fixtures.
