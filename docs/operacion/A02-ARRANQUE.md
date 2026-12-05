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
