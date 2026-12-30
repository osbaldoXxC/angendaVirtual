# T-031 · Ensayo local de entrega y retorno de I03

**G13 local · PASS · 21 de diciembre de 2026.** Máquina A ensayó el cambio del backend y la recuperación con PostgreSQL sintético. El resultado se limita al laboratorio. No se promovió a `main`, no se publicó en un registro externo ni se ejecutó infraestructura facturable.

## Alcance y ventana simulada

T-030 quedó integrado en [#93](https://github.com/osbaldoXxC/angendaVirtual/pull/93). La [campaña I02](evidencias/I02/cobertura-v8.md) y sus [contadores](evidencias/I02/cobertura-t030.json) cubren 331 fuentes. El corte final V8 e Istanbul alcanzó 89,95 % de líneas, 93,00 % de funciones, 85,57 % de ramas y 86,64 % de sentencias. Se conserva el alcance de G01–G12 y sus limitaciones. Este ensayo no recertifica esos controles para producción.

Administrador registrado en T031-01, osbaldoXxC. Operador de ensayo y verificación automatizada, Máquina A. El suplente queda por designar. La autorización de validación por IA solo cubre el entorno aislado.

> Aviso simulado para el grupo ficticio del laboratorio, sin envío. Durante la ventana de diez minutos desde 20:48:22 UTC se interrumpirá la API de ensayo. No registrar cambios. Verificaremos la versión y la recuperación del calendario antes de confirmar el fin del ejercicio.

Se detiene la prueba ante una identidad incorrecta, un fallo de migración o TLS, un respaldo ilegible o una discrepancia de datos. El retorno se fuerza durante el ejercicio aunque la candidata pase. Se conserva la base migrada mientras se verifica la recuperación en otra base. Una restauración al punto de copia perdería las escrituras posteriores. El ensayo no permitió escrituras de usuarios durante la ventana.

## Corrección verificada

La imagen de `ef61630` con ID `sha256:45ac57a0412406eed1f710b1065a66524db1df060efb3c04df8aacd3f3bd694d` migró pero no pudo importar `relative-day.js` al arrancar. Con autorización del propietario se amplió el contexto en `build.ps1` y la copia en `Dockerfile.backend` exclusivamente para `packages/shared/src/relative-day.ts` y `packages/shared/src/spanish-duration.ts`. La bitácora corresponde a la imagen reconstruida desde Git con ambas fuentes, sin capas diagnósticas ni montajes de código.

## Identidad y publicación local

| Versión | Commit Git | ID de imagen Docker local |
| --- | --- | --- |
| Referencia previa del laboratorio | `8bd47cb0824157c6f28284140bdf406a225b6eed` | `sha256:e8480dd4268ac0a20dac9cc68e6bde6ec63dc809eee7b813c89ee97fdc952d61` |
| Candidata corregida | `97b7a9ca2f66eb8d1d31a6f55c36a14b8932d95a` | `sha256:90012408ee61366cc283251ce98d23061601e3a7986a0e7a29497d7784963f81` |

Docker Engine 28.5.1, Linux AMD64, Node 24.22.3, usuario `node` (UID 1000), Prisma 7.10.1. PostgreSQL 18.7 fijado por [image-lock.json](../../infra/terraform/agenda/runtime/image-lock.json) en `sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`.

Para repetir la construcción desde cada revisión limpia, usar `./infra/terraform/agenda/runtime/build.ps1 -Platform linux/amd64`. La candidata se construyó directamente con ese comando. Solo para la referencia previa se usó una copia temporal del [script](../../infra/terraform/agenda/runtime/build.ps1) con raíz explícita, SHA fijo en lugar de HEAD y prefijo local `agenda-i03-lab`. Se conservó el contexto de `git archive` y el Dockerfile de cada revisión. La publicación simulada terminó en el almacén local. Se compararon sistema, arquitectura, usuario y etiqueta OCI de revisión mediante `docker image inspect`. Se seleccionó cada imagen por ID completo con `--pull never` y se verificó el campo `.Image` del contenedor iniciado. Estos ID no acreditan procedencia ni un digest publicado de registro.

## Bitácora y comprobaciones

Se adaptó temporalmente [verify.ps1](../../infra/terraform/agenda/runtime/verify.ps1) para alternar las imágenes y las bases. Se usaron una red Docker interna sin puertos publicados, PostgreSQL en tmpfs, certificado efímero y secretos sintéticos. La API se ejecutó con sistema de archivos de solo lectura, sin capacidades Linux y sin privilegios adicionales.

| UTC | Operación | Resultado observado |
| --- | --- | --- |
| 20:48:22 | Inicio del laboratorio y migración de referencia | 78 migraciones completas, un usuario y un calendario vinculado |
| 20:48:28 | API previa y respaldo antes del cambio | HTTPS correcto, archivo legible y huella calculada |
| 20:48:33 | API candidata tras migrar | 80 migraciones, mismo propietario y calendario, tablas de historial y feedback presentes |
| 20:48:35 | Inicio del retorno por ID previo | Copia intacta, restaurada en la base vacía `restored` |
| 20:48:40 | Fin del ensayo | 78 migraciones en la copia, HTTPS previo correcto, base candidata aún con 80 |

1. Ejecutar en cada imagen `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` sobre `agenda_test`. Entre la primera migración y el respaldo, insertar un usuario y su calendario con UUID sintéticos terminados en 1 y 2. Contar las migraciones finalizadas sin reversión, las filas y la relación exacta por ambos UUID.
2. Antes de migrar la candidata, ejecutar `pg_dump -U agenda_test -Fc -f /tmp/rollback.dump agenda_test` y `pg_restore --list /tmp/rollback.dump`. SHA-256 antes del cambio y antes de restaurar, `51fdaf5f8f943f13d7bee3cbabfe3c91f2018c3bcdfdb82e1239f442f810b590`. La huella corresponde a esa copia efímera.
3. Comprobar que `20261218000200_nlu_private_history` y `20261218000300_nlu_feedback_retention` agregan las tablas `nlu_history_conversations` y `nlu_feedback`. Consultar ambas con `to_regclass` en cada etapa. Deben faltar en la referencia y en la copia restaurada.
4. Con la candidata detenida, ejecutar `createdb -U agenda_test restored` y `pg_restore --exit-on-error --single-transaction -U agenda_test -d restored /tmp/rollback.dump`. Apuntar la referencia previa a `restored`, comprobar `prisma migrate status` y repetir la consulta de identidad y los recuentos. Verificar por separado que la candidata conserva sus dos tablas.
5. En los tres arranques consultar por HTTPS `GET /api/v1/auth/sessions` en el puerto interno 8443 con la CA del ensayo. Sin credenciales se obtuvo 401 sin emisión de cookie. Con origen ajeno se obtuvo 403. Ambas respuestas indicaron `no-store`. Estas sondas comprueban el límite HTTP. Los datos se contrastaron directamente en PostgreSQL.

Prisma avisó que no detectó la versión de OpenSSL y seleccionó su variante 1.1.x. Las migraciones y la consulta de estado finalizaron correctamente en este entorno. Al terminar se retiraron contenedores, red y archivos de custodia temporales.

## Alcance de aceptación y deuda

- AP619 y AP621 pasaron en simulación local. La referencia anterior sirve solo para este ejercicio. CI no publica imágenes.
- AP1197, AP1198 y AP1199 se cubrieron con aviso ficticio, aislamiento, criterios de aborto y recuperación local. No existe ventana productiva autorizada.
- AP620 sigue pendiente en ARM64 real. I02 conserva la validación física, ingreso TLS externo, carga nativa, recuperación operativa, RPO/RTO y costo total. Se mantienen separados los hallazgos de seguridad, incluido el pin conservado de setuptools 78.1.0, y el alcance parcial de ML06.04.
- I03 conserva la designación del suplente, la revisión de seguridad y procedencia del artefacto real, permisos específicos, ventana y aviso efectivos, promoción, publicación, despliegue y restauración reales. El ensayo no autoriza usar datos privados, pagar servicios ni exponer el sistema.
