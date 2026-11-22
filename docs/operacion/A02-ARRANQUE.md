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

Los workspaces privados iniciales reservan las fronteras `apps/web`, `apps/mobile`, `apps/backend` y `packages/shared`; no contienen aplicaciones ni dependencias de producto.
