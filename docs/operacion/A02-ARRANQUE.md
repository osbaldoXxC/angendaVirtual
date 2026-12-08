# A02 — Verificación local

Base: Node.js 24.22.3 y pnpm 11.25.0. Las versiones directas se encuentran fijadas en `package.json` y las transitivas en `pnpm-lock.yaml`.

```sh
pnpm install --frozen-lockfile --ignore-scripts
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

## Verificador Docker sobre develop 41bdb7a

El commit `3650d7e3b021541463e71f451b410689b3e8ee5e` recupera la corrección local de `2ce3f1c` sobre la base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`. La imagen incluye el agregador que importa la prueba de cobertura.

Verificación dirigida en Windows con Docker Engine 28.5.1, imagen Linux amd64, Node 24.22.3 y pnpm 11.25.0.

```sh
docker compose -p agenda-a02-verify-41bdb7a run --build --rm verify pnpm test tests/coverage-aggregate.test.ts
```

Resultado **PASS**. La construcción instaló el lockfile congelado con scripts desactivados (AP654 y AP743 en este entorno), generó el cliente Prisma y el contenedor sin red pasó las tres pruebas de agregación. Prisma emitió una advertencia de detección de OpenSSL durante la generación. Quedan pendientes la verificación consolidada de A02, CI de la rama, ARM64 nativo y los controles de seguridad pendientes del módulo.

## Contexto de construcción de los workspaces

La exclusión recursiva en `.dockerignore` evita incorporar dependencias instaladas en los workspaces del host. Así, la imagen instala las dependencias con el lockfile congelado para su propia plataforma.

Verificación dirigida en Windows y Docker Engine 28.5.1 sobre la base `cb10a93` con el cambio local. Un contexto sintético incluyó un manifiesto y un archivo de prueba en `apps/backend/node_modules/`. Se ejecutó `docker build --output type=local,dest=<directorio-temporal> <contexto-temporal>` con una imagen `scratch` que copia `apps`. El patrón anterior incluyó ambos archivos. Con el cambio se conservó el manifiesto y se excluyó la dependencia local. Resultado **PASS** para el aislamiento del contexto en AP654.

Docker Scout CLI 1.18.3 solicitó iniciar sesión al ejecutar `docker scout cves --only-severity critical,high local://agenda-a02-verify-41bdb7a-verify:latest` y devolvió código 1. El escaneo queda **NO EJECUTADO** para AP753.

## Verificación del contenedor — 8 de diciembre de 2026

Esta campaña parte de `afd892e` e incluye los cambios locales en `Dockerfile` y `pnpm-workspace.yaml`. Entorno: Windows, Node.js 24.22.3, pnpm 11.25.0; PostgreSQL no aplica a esta verificación. La imagen final usada fue `sha256:294c152846442ad9e2ac3d9ff82be272d243a8d4b12f76bb301539d9b963f8ca`.

- **PASS:** build final con caché; ejecución del verificador como `node`, con red desactivada: 83 pruebas en 14 archivos. Se omitió una prueba específica de Windows.
- **PASS:** ejecución con perfil read-only y `/tmp` en tmpfs; typecheck, lint y format:check sin red.
- **FAIL:** build con red desactivada; la instalación de pnpm no pudo resolver `registry.npmjs.org` (`EAI_AGAIN`).
- **NO EJECUTADO:** instalación fría normal, prueba ARM64 nativa, CI y Docker Scout. Prisma mostró advertencia de detección de OpenSSL.

El resultado confirma estas comprobaciones locales del contenedor, pero no cierra A02 ni acredita criterios AP o gates globales. El build final reutilizó caché; la instalación fría sigue pendiente.
