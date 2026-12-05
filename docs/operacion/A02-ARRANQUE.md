# A02 — Verificación local

Base: Node.js 24.22.3 y pnpm 11.25.0. Las versiones directas se encuentran fijadas en `package.json` y las transitivas en `pnpm-lock.yaml`.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
$env:DATABASE_URL = "postgresql://agenda_test:synthetic-test-only@127.0.0.1:5432/agenda_test"
pnpm --filter @agenda-virtual/backend exec prisma generate
Remove-Item Env:\DATABASE_URL
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
docker compose run --build --rm verify
```

Los scripts de instalación de dependencias están deshabilitados; cualquier excepción requiere revisión. Docker usa una imagen de Node identificada por digest y el contenedor de verificación no tiene red ni acceso de escritura al sistema de archivos, salvo `/tmp`. No hay aplicación ni despliegue configurados.

Las pruebas actuales comprueban exclusivamente los invariantes iniciales del monorepo. No representan cobertura del producto ni validan la matriz de escenarios críticos. La agregación de cobertura web, móvil y backend, los gates de seguridad correspondientes requieren evidencia posterior. La imagen de verificación se construyó y sus dos pruebas se ejecutaron en Linux ARM64 emulado; esto no sustituye pruebas en hardware ARM64 nativo.

Los workspaces privados iniciales reservan las fronteras `apps/web`, `apps/mobile`, `apps/backend` y `packages/shared`. A03 añadió persistencia mínima al backend; aún no hay aplicación ni autenticación completas.

## Actualización de seguridad de desarrollo

El 4 de diciembre de 2026 `pnpm audit --audit-level high` detectó `cross-spawn` 7.0.6 con [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) (crítico) y [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) (alto), que afectan el manejo de argumentos en Windows bajo las condiciones de los avisos. Las rutas incluyen ESLint y `foreground-child`; no se ha demostrado explotabilidad de una ruta concreta del proyecto.

La sustitución acotada fija 7.1.0 para las referencias 7.0.6. Se revisaron metadatos npm: licencia MIT, mismo rango de Node y dependencias que 7.0.6, sin scripts de instalación; el paquete descargado tiene integridad `sha512-/PHUIV1x/hZLpJN8KmyV2aYkT8pll4RjQ59TmhwkL/9B4HdOtlBQ2pos6iB2cfVRzpGHk3HXlRa8sdVYrPjIYw==`. La instalación se realizó con `--ignore-scripts`. El audit posterior no informó vulnerabilidades conocidas; typecheck, lint, formato y dos pruebas unitarias pasaron. Un ensayo sintético en Windows con un archivo `.cmd` y un argumento de inyección no creó el marcador de prueba; no demuestra ausencia de otras vías de ataque ni aprueba G06 global.

Una prueba reproducible de `pnpm test` en Windows usa un `.cmd` que reenvía argumentos y comprueba la preservación de barras y comillas, además de que no se cree un marcador de inyección. Pasó con 7.1.0 y el control sintético falló con 7.0.6 descargado por separado sin scripts. La prueba se omite en sistemas distintos de Windows; CI Linux no sustituye su ejecución en Windows. El workflow incluye un job de Windows para ejecutarla; su resultado debe comprobarse en cada ejecución.

## Verificación incremental — 2026-12-05

- Base: `develop` `16af19534eb21c2c95b39b80c1a13e681b7b689e`; cambio probado: `2ce3f1c8a78c14e359da22e29428a584fa03a801` en `feature/a02-fix-verify-container`.
- Corrección: la imagen local no copiaba `experiments/coverage-aggregate.mjs`, importado por `tests/coverage-aggregate.test.ts`; `docker compose run --build --rm verify` fallaba por ese módulo ausente. Se añadió la copia explícita.
- Windows / Node 24.22.3 / pnpm 11.25.0: `pnpm install --frozen-lockfile --ignore-scripts`, `prisma generate` con URL ficticia de loopback, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm test` PASS (14 archivos, 45 pruebas). `pnpm test:coverage:all` PASS (28 archivos, 130 pruebas; sentencias 96.50%, ramas 93.39%, funciones 98.55%, líneas 97.54%).
- PostgreSQL 18.7 aislado en `127.0.0.1:55437`: `prisma migrate deploy` PASS (11 migraciones); prototipo de transacciones PASS (10 escenarios sintéticos); prototipo Argon2id PASS.
- Contenedor Linux fijado por digest, sin red: instalación congelada y generación Prisma PASS; `pnpm test` PASS (13 archivos, 44 pruebas; una prueba exclusiva de Windows omitida en Linux).
- `pnpm audit --audit-level high`: salida 0, una vulnerabilidad LOW en `minimatch` (`GHSA-3924-r96c-gp9w`); ninguna HIGH/CRITICAL reportada. No se alteró el lockfile.
- Limitaciones: no se ejecutó GitHub Actions contra este SHA ni en hardware ARM64 nativo; la matriz ejecutable AP sigue incompleta y la cobertura agregada de publicación pertenece a I02. A02 permanece `PARTIAL`.

## Trazabilidad AP acotada a A02 — 2026-12-05

Base documental: `develop` `16af19534eb21c2c95b39b80c1a13e681b7b689e`; evidencia local de comandos en `2ce3f1c8a78c14e359da22e29428a584fa03a801`, registrada en `a9ff0ef` sobre `feature/a02-fix-verify-container`. Esta tabla asigna solo los AP candidatos pertinentes a A02; no completa la matriz general de A01/I02 ni cambia el estado `PARTIAL`.

| AP | Aplicabilidad y resultado para A02 | Evidencia concreta y límite |
|---|---|---|
| AP651 | Aplica — `PASS` local | `node --version` → `v24.22.3`; `Dockerfile` y `.github/workflows/verify.yml` fijan Node `24.22.3`. CI actual y ARM64 nativo no ejecutados. |
| AP654 | Aplica — `PASS` | `pnpm install --frozen-lockfile --ignore-scripts` pasó en Windows y en el contenedor Linux; el lockfile no se actualizó durante la verificación. |
| AP672 | Aplica — `PASS` de configuración; ejecución `NO EJECUTADO` | Revisión de `.github/workflows/verify.yml`: solo jobs de calidad y seguridad Windows, `contents: read`, sin publicación/despliegue ni credenciales productivas. No hay corrida de Actions para el SHA revisado. |
| AP689 | Aplica — `PASS` | `pnpm lint` pasó en Windows con Node `24.22.3` (evidencia del cambio `2ce3f1c`). |
| AP690 | Aplica — `PASS` | `pnpm format:check` pasó en Windows con Node `24.22.3` (evidencia del cambio `2ce3f1c`). |
| AP691 | Aplica — `PASS` | `tsconfig.json` mantiene `strict: true`; `pnpm typecheck` pasó en Windows con Node `24.22.3`. |
| AP692 | Aplica — `PASS` de configuración; ejecución `NO EJECUTADO` | `.github/workflows/verify.yml` limita permisos a lectura y contiene verificaciones; no se publica ni despliega. No se comprobó ejecución remota para este SHA. |
| AP742 | Aplica — `PASS` de fijación | `package.json` fija versiones directas y `pnpm-lock.yaml` fija resoluciones; instalación congelada pasó. La auditoría de seguridad se evalúa por separado en AP753/AP755. |
| AP743 | Aplica — `PASS` | `pnpm install --frozen-lockfile --ignore-scripts` pasó tanto en Windows como dentro del verificador Linux; no se alteró el lockfile. |
| AP744 | No aplica a la implementación A02 — `N/A` | A02 solo configura el monorepo JS/TS; `docs/operacion/RETENCION-Y-MONOREPO.md` reserva la gestión de Python y Terraform por separado. No se eligieron herramientas ni versiones para esos módulos. |
| AP745 | Aplica — `PASS` para la actualización documentada | `docs/operacion/A02-ARRANQUE.md` registra auditoría y regresión Windows de `cross-spawn`; `pnpm test` pasó en Windows. No se publicó ni desplegó el cambio. |
| AP751 | Aplica — `NO EJECUTADO` como ciclo periódico | Hay auditorías registradas el 4 y 5 de diciembre; no existe evidencia de una cadencia periódica de 15 días ni de su responsable. |
| AP752 | Aplica — `PASS` para el incidente observado | La detección de `cross-spawn` del 4 de diciembre quedó seguida por auditoría, corrección y regresión documentadas ese día. No se probó un detector automatizado continuo. |
| AP753 | Aplica — `PARTIAL` | `pnpm audit --json` y `pnpm why minimatch` cubren el árbol npm/lockfile; falta escaneo de imagen base Docker y los demás componentes aplicables. Hallazgo registrado debajo. |
| AP754 | Aplica — `NO EJECUTADO` fuera de la configuración local | En `.github` solo se encontró `workflows/verify.yml`, sin actualización automática declarada; no se inspeccionaron ajustes externos del repositorio GitHub. |
| AP755 | Aplica — `PASS` para el registro de esta alerta | El análisis siguiente registra fecha/fuente, título, versión resuelta, severidad, rango, condición de explotación, exposición observada, tratamiento propuesto y límites; no cierra auditorías adicionales. |
| AP1212 | Aplica — `PASS` | `git merge-base HEAD develop` → `16af19534eb21c2c95b39b80c1a13e681b7b689e`; rama `feature/a02-fix-verify-container`, creada desde ese `develop` limpio. |
| AP1216 | Aplica — `PASS` local | Los cambios de A02 permanecen en `feature/a02-fix-verify-container`; no se hicieron commits directos en `main`/`develop`, push ni merge. |
| AP1217 | Aplica — `PASS` como control de estado | A02 permanece `PARTIAL`; no se declara `READY`/`VERIFIED` mientras faltan ejecución de Actions para el SHA, ARM64 nativo y cierres globales que corresponden a I02. |
| AP1221 | Aplica solo a la ficha A02 — `PASS` | `docs/gobierno/tareas/A02.md` contiene subtareas, dependencia, skills, verificaciones y criterios de salida. No se certifican aquí las otras fichas WBS. |
| AP1222 | Aplica — `PASS` | `powershell -NoProfile -File scripts/verify-plan-integrity.ps1` verifica IDs, dependencias y DAG; resultado reproducible registrado abajo. |
| AP1223 | `NO EJECUTADO` global | Esta tabla aporta una asignación acotada a A02; no demuestra que A01 haya registrado todos los AP con dueños y consumidores. |
| AP1224 | Aplica — `PASS` como control de no cierre | `docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md` mantiene G05 `PARTIAL / NO APROBADO`; esta evidencia no declara cobertura global ni escenarios críticos completos. |
| AP1225 | Aplica — `PASS` en esta verificación | Se consultaron solo ficha A02, índice, protocolo, filas AP relevantes, evidencia operativa y skills necesarias; no se cargó historial, corpus ni dataset. |

Los estados de esta tabla describen únicamente la evidencia y el alcance A02 indicados; no equivalen a cierre global de AP, de G05 ni de A02.

### Hallazgo supply-chain de minimatch — AP753/AP755

El 2026-12-05, con Node `24.22.3` y pnpm `11.25.0`, `pnpm audit --json` identificó `minimatch@11.0.9`, marcada `dev: true`; `pnpm why minimatch` mostró rutas por ESLint y TypeScript-ESLint. No hay referencias directas a `minimatch` en `apps/`, `packages/`, `tests/`, `experiments/` o `.github/`.

La [GitHub Advisory Database GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), título *minimatch: Proto Key Bypasses Cache-Key Weighting in minimatch's Shared Matcher Cache*, clasifica el caso como bajo (CVSS 3.7), afecta `>=11.0.6 <=11.0.9` y fija `11.0.10`. Describe envenenamiento de la caché compartida cuando una llamada pasa opciones JSON no confiables que contienen `__proto__` y luego otra llamada reutiliza el mismo patrón; puede cambiar el resultado booleano de coincidencia/case-sensitivity. El aviso especifica que no es contaminación global de `Object.prototype`, ejecución remota ni divulgación de datos.

La dependencia solo aparece en herramientas de desarrollo, no en el árbol de producción. No se encontró llamada propia ni flujo probado que entregue opciones no confiables a esa API, así que la explotación en este repositorio no está demostrada. Tratamiento: se actualizó únicamente el lockfile de `11.0.9` a `11.0.10` con `pnpm update minimatch --no-save --lockfile-only --ignore-scripts`; la integridad resultante es `sha512-L3/cjhQ5E6lft0VCp/2mO3Ic74RnutKy3rz7iGwp/6w1hKcO262g2rbfacFyw6eBig5OdI0nu5PpuA0/WQs9Tw==`. La metadata consultada el 2026-12-05 indica Node `20 || >=22`, compatible con el Node del proyecto; no se añadió dependencia directa. `pnpm install --frozen-lockfile --ignore-scripts` y `pnpm audit --json` posteriores pasaron; la auditoría reportó cero vulnerabilidades en todas las severidades y `pnpm why minimatch --prod` no encontró dependencia de producción. AP755 pasa para registrar y tratar esta alerta; AP753 permanece `PARTIAL` hasta escanear la imagen base Docker y los demás componentes aplicables.

Intento de escaneo de imagen (2026-12-05): Docker Scout CLI `1.18.3` estaba instalado. `docker scout cves --format sarif --output <archivo-temporal> local://a02-verify-container-verify:latest` no generó reporte: el CLI pidió iniciar sesión con Docker ID y terminó con código 1. La imagen examinada localmente tenía ID `sha256:10012ad7a6e673995cb66e71ff65f8aa38361797b13ef4921159d7f09db3faa1`; sin autenticación, no se atribuyen hallazgos ni ausencia de vulnerabilidades. AP753 sigue `PARTIAL`.

Regresión posterior al cambio del lockfile (2026-12-05): `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm audit --json`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm test` pasaron en Windows. La auditoría terminó con 0 vulnerabilidades. `pnpm test:coverage:all` pasó con PostgreSQL 18.7 sintético, `DATABASE_URL` de loopback y `AGENDA_ALLOW_SYNTHETIC_DB=1` (28 archivos, 130 pruebas; sentencias 96.50%, ramas 93.39%, funciones 98.55%, líneas 97.54%). En la misma base aislada pasaron `prisma migrate deploy` (11 migraciones), `prisma generate` y los prototipos de transacción de login y hash Argon2id. `docker compose run --build --rm verify` terminó con código 0: 13 archivos y 44 pruebas pasaron; la prueba exclusiva de Windows se omitió en Linux. La imagen registró una advertencia de Prisma al detectar OpenSSL y usó su fallback `openssl-1.1.x`; la generación y el verificador finalizaron correctamente. El contenedor PostgreSQL temporal se eliminó al terminar.

## Integridad programática del plan — 2026-12-05

En `feature/a02-fix-verify-container` se ejecutó `powershell -NoProfile -File scripts/verify-plan-integrity.ps1`: PASS. Encontró 27 fichas y 27 filas WBS coincidentes; 142 IDs de subtarea únicos sin duplicados; todas las dependencias apuntan a tareas existentes y el DAG no contiene ciclos. Comparó el catálogo con las 74 filas de rangos de trazabilidad: 1,228 IDs AP únicos en ambos, sin duplicados, huecos ni diferencias. Esta comprobación valida integridad documental; no indica que las tareas o casos AP estén implementados o ejecutados.
