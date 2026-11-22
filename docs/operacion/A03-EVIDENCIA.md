# A03 — Evidencia del primer corte de persistencia

Estado: PARCIAL. La cuenta con identificador UUID y la agenda única por propietario son infraestructura mínima. No existen registro, autenticación ni API de agenda; este corte no demuestra autorización de usuario final ni cierre completo de A03.

## Entorno de prueba

- Node 24.22.3; Prisma y cliente 7.10.1; PostgreSQL 18.7 local, imagen `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`. Solo datos ficticios, puerto ligado a localhost y credenciales efímeras externas a Git.
- `prisma validate`, `prisma migrate dev`, `prisma generate`: PASS sobre la base local aislada.
- `prisma migrate deploy` en una segunda base vacía: PASS; segunda ejecución: ninguna migración pendiente.
- `pnpm test:integration`: seis pruebas PASS con PostgreSQL real: unicidad concurrente, plan de índice, filtro de dueño, FK de dueño inexistente, prohibición de borrado de dueño referenciado y rollback transaccional. El plan fuerza la consideración del índice por el tamaño mínimo de fixtures; no es un benchmark.
- `pg_dump -Fc` y `pg_restore --exit-on-error`: PASS local para un propietario y una agenda ficticios. No prueba RPO/RTO ni restauración en producción.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` y `docker compose run --build --rm verify`: PASS locales. La imagen de verificación ejecutó `prisma migrate deploy` y las cinco pruebas de integración contra PostgreSQL sintético en una red Docker temporal: PASS, como usuario sin privilegios y con sistema de archivos de solo lectura. Prisma advirtió falta de detección de OpenSSL en la imagen slim; la compatibilidad completa de esa imagen como runtime sigue pendiente de revisión.

## Trazabilidad y seguridad

- AP1083–AP1084: evidencia parcial a nivel de constraint PostgreSQL; alta vía API y autorización aún NO EJECUTADAS.
- AP1085–AP1088: NO EJECUTADAS de extremo a extremo. El filtro por dueño recibe identidad confiable desde el backend; A04 debe verificar sesión y vincularla al contexto autorizado. No aceptar propietario desde el cliente como autoridad.
- AP1150: fixtures ficticios usados. AP1153–AP1155 y G05/G11 completos: NO EJECUTADOS; no se declaran aprobados por estas pruebas.
- El lockfile candidato original incluía `effect@3.20.0`, afectado por GHSA-7589-6fvf-x4pw. Se agregó una sustitución acotada a `effect@3.22.1` para `@prisma/config@7.10.1`; la resolución corregida reportó cero advisories en `pnpm audit` y las pruebas anteriores pasaron. La compatibilidad de toda la superficie de Prisma y ARM64 nativo sigue pendiente; no clasificar el aviso original como falso positivo.
- CI define un servicio PostgreSQL local con credenciales de prueba ficticias y ejecuta migración, generación y pruebas de integración. Aún no se ha ejecutado el workflow de esta rama en GitHub.

## Restricciones

Ninguna migración ha sido aplicada a datos reales ni a infraestructura remota. La autorización, las sesiones, el alta de identidad y el aprovisionamiento de la agenda quedan para A04 y sus decisiones documentadas. Persisten decisiones sobre modelo completo, retención, permisos y condiciones residuales. No iniciar A04 desde esta rama hasta integrar A03 conforme al flujo aprobado.

## Alcance de cobertura actual

La instrumentación V8 incluye archivos fuente bajo `apps/` y `packages/`, incluso si ninguna prueba los importa; excluye dependencias instaladas, pruebas, configuraciones y declaraciones de tipos. En el corte actual, la suite de integración cubrió una línea y una función de un único archivo; no existen ramas instrumentadas. Este resultado no demuestra G05: faltan código y suites de web y móvil, agregación V8/Istanbul y escenarios críticos de identidad. Las pruebas unitarias solas muestran cero cobertura del repositorio de agendas, sin contar el manifiesto JSON como aplicación.

## Ensayo ARM64 emulado

La imagen de verificación `linux/arm64` se construyó desde la rama integrada `432ca451221b91d5782079d2d94dd9b656817a57` y ejecutó la migración y seis pruebas de integración con cobertura contra PostgreSQL ficticio local: PASS. El proceso ARM64 se ejecutó bajo emulación y PostgreSQL en el host x64, compartiendo una red temporal; ambos contenedores se retiraron al terminar. Los reportes V8 se escribieron en `/tmp/agenda-coverage` mediante `--coverage.reportsDirectory=/tmp/agenda-coverage` porque el sistema de archivos del contenedor es de solo lectura.

Prisma mostró un aviso de detección de OpenSSL en la imagen slim pese a pasar las pruebas. Esta evidencia no demuestra compatibilidad ni rendimiento en hardware ARM64 nativo, ni cierra AP652 o G10.

## Biblioteca OpenSSL en la imagen de verificación

La imagen Node slim no incluía `libssl3` del sistema. Se evaluó `libssl3=3.0.22-1~deb12u2` desde repositorios firmados de Debian en contenedores descartables x64 y ARM64 emulado: `prisma validate` pasó sin el aviso de detección. SHA-256 de los paquetes consultados: x64 `cb4784740daa9b3b0eaea2b444bbefa686794afbbf3d678d238c1fd9875f2efd`; ARM64 `3d04ecd8d0f57fed50d205abaeedfcc84c1960073ea085719c00add44b0ccd7f`. La versión queda fijada; la disponibilidad del paquete en los repositorios de Debian debe revalidarse en futuras construcciones. No prueba rendimiento ni hardware ARM64 nativo.

Con la biblioteca fijada integrada en la imagen de verificación x64, la migración y las seis pruebas de integración pasaron en contenedores sintéticos de solo lectura sin el aviso de OpenSSL. En ARM64 emulado se validó el esquema tras instalar esa biblioteca en un contenedor descartable; aún no se ha probado la imagen final completa en hardware ARM64 nativo.

## Auditoría de seguridad pendiente de la alternativa OpenSSL

La alternativa `libssl3=3.0.22-1~deb12u2` se mantiene solo en una rama local de evaluación: Debian señala problemas sin corregir en esta versión, incluidos CVE-2026-121482 y CVE-2026-84786. GitHub/NVD los muestran con severidad alta, mientras Red Hat los clasifica como moderados. La primera condición requiere verificar CMS/PKCS#7 con comprobación CRL; la segunda requiere un cliente TLS con DANE habilitado. Las pruebas locales usan una base sintética y no se ha demostrado que esas rutas sean alcanzables en el caso de uso, pero tampoco se han clasificado como falsos positivos mediante revisión humana autorizada.

Fuentes: https://security-tracker.debian.org/tracker/CVE-2026-121482, https://security-tracker.debian.org/tracker/CVE-2026-84786, https://github.com/advisories/GHSA-frqh-hqg8-j36v, https://github.com/advisories/GHSA-fwhc-6r4g-7gqw. No promover la imagen propuesta ni declarar G06 aprobado hasta clasificar severidad y exposición y resolver o actualizar lo que corresponda. Revisar de nuevo tras cambios de versión o de superficie de uso.
