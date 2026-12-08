# Primitiva aislada de diario de cierres — A04

Estado: experimental y no integrado. No autoriza solicitudes ni resuelve la contención o seguridad de sesiones. No hay adaptador de PostgreSQL ni garantía multiproceso demostrada.

## Contrato operativo

En Linux, un operador preaprovisiona un directorio privado, propietario del proceso, modo 0700, en un sistema de archivos local confiable que garantice `fsync` de archivo y directorio y `link` atómico sin reemplazo. El directorio y sus ancestros no pueden ser renombrados, sustituidos o modificados por otros actores mientras opera el proceso. El archivo `identity.json` es regular, propietario del proceso, modo 0600, con un único enlace y contenido `{"version":1,"storeId":"UUID","dbEpoch":"UUID"}`. Las identidades son identificadores aleatorios provisionados externamente; el epoch cambia al restaurar o sustituir la base. El servicio nunca crea ni repara el almacén. Respaldos y restauraciones requieren un procedimiento externo que mantenga coherencia entre diario y base. Los temporales huérfanos requieren diagnóstico y limpieza operacional segura bajo el mismo bloqueo; se ignoran al enumerar, no prueban ausencia de una intención perdida.

`openExisting` verifica plataforma e identidad. `recordAuthorizedIntent` recibe una decisión previamente autorizada cuyo llamador asigna un UUID estable en minúsculas antes del primer intento. Cada reintento debe usar el mismo ID y los campos originales, incluido el instante. El diario guarda ese ID, la sesión, el tipo, el instante y las referencias opcionales del actor. Publica mediante un temporal exclusivo, sincroniza el archivo, crea un enlace sin reemplazo y sincroniza el directorio.

- `ok` confirma la sincronización del directorio con el registro final. Si el ID ya existe, compara todos los campos del registro validado y vuelve a sincronizar el directorio. Si una interrupción dejó ambos nombres, el reintento con contenido idéntico verifica que el temporal comparte dispositivo e inodo con el archivo final y elimina únicamente ese enlace temporal.
- `conflict` indica que el mismo ID ya identifica otro contenido válido. El diario conserva ambos nombres del registro existente si todavía hay un temporal enlazado.
- `unavailable` indica que la entrada es inválida o que el intento falló antes de publicar, tras verificar que el ID no tenía una entrada final.
- `indeterminate` indica que el diario no pudo confirmar el resultado durable y el ID puede existir. Incluye fallos después de iniciar el enlace, durante la sincronización del directorio o antes de poder verificar el almacén y el ID. La recuperación usa el mismo ID y contenido.

`getPending` y `scanPending` devuelven pendiente, limpio o no disponible. Un archivo todavía enlazado a un temporal hace fallar la lectura hasta reconciliarlo. `ack` requiere verificar en la base el commit durable de la intención exacta antes de borrar y sincronizar el directorio. La idempotencia local cubre el registro pendiente. Después de `ack` el diario carece de historial del ID, por lo que la integración deberá consultar la confirmación durable de la operación antes de un reintento tardío y deduplicar por ID en la base.

El adaptador pendiente `ClosureJournalCoordinator` debe mantener el mismo bloqueo exclusivo de sesión PostgreSQL durante toda la operación y los commits pertinentes en todos los procesos y despliegues. Su comprobación debe vincular el ID exacto con un commit en la fuente de verdad.

**Límite esencial.** Una respuesta `unavailable` o `indeterminate`, una caída o pérdida de almacenamiento requiere un interbloqueo externo prearmado y durable que impida operaciones ordinarias hasta la recuperación y reconciliación. La activación depende de demostrar ese interbloqueo, la detección de fallos entre procesos, la integridad ante pérdida total o rollback del volumen, la autenticación de archivos, el adaptador de bloqueo y el flujo de extremo a extremo. El almacenamiento debe protegerse de modificaciones por otros actores, incluidas las realizadas con la identidad del servicio. Windows falla cerrado.

## Evidencia local limitada

Árbol de trabajo sin commit sobre `64530502f3f831e87fa92a1267fe19591dcd9fd7`. Comando dirigido `pnpm exec vitest run tests/closure-intent-journal.test.ts`.

- **Linux, PASS.** Seis pruebas pasaron y se omitió la prueba específica de plataformas no compatibles. Contenedor local `agenda-a02-verify-permissions:local`, Node 24.22.3. Se probó el fallo de sincronización del archivo antes del enlace, el de directorio después del enlace y durante el reintento, la reconciliación de los dos enlaces al mismo inodo y el rechazo de contenido distinto. Cuatro procesos publicaron registros distintos y recibieron SIGKILL antes de devolver el resultado al llamador. Los registros siguieron visibles y el reintento conservó el mismo conjunto de IDs.
- **Windows, PASS.** Pasó la prueba de plataforma no compatible y se omitieron las seis de Linux. Node 22.12.0.
- **TypeScript, ESLint y Prettier dirigidos, PASS.** Windows, Node 22.12.0. `pnpm exec tsc --ignoreConfig --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --noEmit --skipLibCheck --types node apps/backend/src/closure-intent-journal.ts tests/closure-intent-journal.test.ts`. Se ejecutaron `pnpm exec eslint` y `pnpm exec prettier --check` sobre el archivo fuente, la prueba y su fixture.

Las pruebas usan un coordinador de prueba sin bloqueo PostgreSQL. Quedaron sin ejecutar los escenarios de pérdida de energía, reinicio del host, pérdida de volumen y bloqueo y commit reales. La evidencia se limita a la primitiva y A04/G05 permanecen parciales.
