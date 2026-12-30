# T-032 · Evidencia y revocación en el laboratorio

El [ADR de autoridad durable](../../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md)
define la admisión. El [ensayo I01.04](recuperacion-local.md) aporta la
lectura de la copia y WAL desde custodia local separada. Este corte
valida el formato firmado y el orden de los bloqueos de PostgreSQL con datos
ficticios.

## Evidencia firmada para el ensayo

`verifyLocalRpoEvidence` comprueba una firma Ed25519 de una clave pública
seleccionada por el laboratorio. La firma cubre una matriz JSON UTF-8,
sin espacios entre elementos, en el siguiente orden:

1. Política `agenda-rpo-local-v1` y entorno `local-test`.
2. Identidad del despliegue, base, sistema PostgreSQL, línea temporal,
   repositorio, emisor, clave y época.
3. Generación y secuencia como cadenas decimales.
4. Hashes SHA-256 del manifiesto y la cadena WAL.
5. LSN recuperable, hora recuperable, observación y vencimiento en
   milisegundos UTC, y referencia al ensayo de restauración.

El verificador usa la identidad fijada por el laboratorio y rechaza
atributos adicionales, tiempos futuros, firmas inválidas o identidades de
otro entorno. Su ventana termina en el primero de los siguientes límites:
vencimiento firmado, observación más diez minutos o punto recuperable más
45 minutos. Devuelve el digest y los datos mínimos de la evidencia. La
admisión según el ADR requiere además el control externo vigente,
secuencia persistida, revocación y una cota hasta el commit.

## Ensayos

```powershell
pnpm exec vitest run apps/backend/tests/rpo-evidence.test.ts
pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts
```

La segunda orden requiere PostgreSQL desechable migrado, la conexión local
a `agenda_test` y `AGENDA_ALLOW_SYNTHETIC_DB=1`. Usa una copia de la
tabla de autoridad en un esquema efímero. Dos conexiones adquieren los
bloqueos en ambas órdenes y una tercera observa la espera con
`pg_blocking_pids`. La generación aumenta cuando se confirma la
revocación, y la admisión ordinaria sigue denegada en ambos órdenes.

El 16 de diciembre de 2026 UTC se verificó el código de
`ebafad8d7d054b31b4315a6dfad60ddd9a35891f`, base `296c621`.
Vitest ejecutó 21 casos de evidencia firmada en Windows. La prueba
transaccional pasó sus dos órdenes en PostgreSQL 18.7 Docker AMD64 y
ARM64 emulado, después de aplicar las 74 migraciones al laboratorio.
El commit autorizado de una cita, la reconciliación completa y G11 operativo
siguen pendientes de ejecución.

## Revocación con la fila ausente y revocaciones simultáneas

Una revocación solo corresponde a una actualización de exactamente una fila.
El bloqueo exclusivo y el incremento se ejecutan en una sentencia de
PostgreSQL. Si falta la fila de autoridad, la admisión devuelve denegación y
la revocación falla con un error neutro. El ensayo comprueba que la
transacción revierte una baja de fila ficticia al propagar ese error.

Con dos revocadores, la segunda conexión espera el bloqueo de la primera.
Una tercera conexión verifica que la generación previa se mantiene visible
hasta confirmar la primera transacción. Las dos confirmaciones incrementan
la generación en dos, sin perder una revocación.

El 16 de diciembre de 2026 UTC pasaron cinco casos de
`pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts --reporter=verbose`
sobre `2b4214ae48b2372a1a275251844561a94f996386`, base `296c621`, PostgreSQL
18.7 Docker AMD64 y ARM64 emulado y 74 migraciones por instancia. El caso de
fila ausente falló primero con el código anterior y pasó tras corregir el
falso éxito. El ensayo cubre la fila ausente y la revocación simultánea del
ADR local. La custodia y la reconciliación externas siguen pendientes.

## Caducidad durante el bloqueo de la fila

En el ensayo local de `ff044926992420ebbef77ad1c9a67c043174db03`, base
`296c621`, una conexión mantuvo un bloqueo exclusivo sin cambiar la
generación. La otra verificó una atestación con 1.500 ms de vigencia y
esperó al ejecutar `holdRpoWriteAuthority`. Una tercera conexión observó
la espera en `pg_blocking_pids` antes y después del vencimiento. Tras
liberar la fila, la atestación fue rechazada con `clock_timestamp()`.
Al evaluarla con `transaction_timestamp()` habría pasado con la misma
firma y generación. El guard denegó el acceso.

El 16 de diciembre de 2026 UTC pasaron los tres casos de
`pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts --reporter=verbose`
en PostgreSQL 18.7 AMD64 y ARM64 emulado, con 74 migraciones aplicadas por
instancia. El resultado cubre el caso de bloqueo prolongado del ADR R
hasta la adquisición del bloqueo. La prueba ejecuta la verificación de
evidencia de forma explícita en el laboratorio. La decisión positiva del
guard y la cota hasta commit durable siguen pendientes.

## Restauración y evidencia de una generación anterior

El siguiente ensayo aplica la migración real de la tabla de autoridad dentro de
PostgreSQL 18.7. Crea una copia base, archiva el WAL del punto de restauración
y el de la revocación posterior, y detiene el origen antes de restaurar.
Registra el número revocado fuera de los dos directorios de datos, dentro
del mismo contenedor local. PostgreSQL restaura la generación 0 y promueve
la línea temporal de 1 a 2. El registro de control conserva la generación 1.

```powershell
node infra/recovery/local/verify-stale-authority.mjs linux/amd64
node infra/recovery/local/verify-stale-authority.mjs linux/arm64
```

Se ejecutó el 16 de diciembre de 2026 UTC sobre
`d47b1892e13e30a8b16912cfb6eb93eaa205b100`, base `296c621`, Node 24.22.3 y
Docker Desktop en Windows. Ambos comandos dieron
`AUTHORITY_PITR_STALE_PROOF_REJECTED`, con LSN `0/3000110`, generación
restaurada 0 y generación externa 1. ARM64 se ejecutó con emulación.

- AP543 · PASS local para replay al punto nombrado y detección del retroceso.
- ADR R · PASS local de rechazo de atestación antigua por cambio de línea
  temporal, cambio de época externa y ambos cambios juntos. La misma firma
  se acepta con la identidad anterior y el reloj del PostgreSQL restaurado,
  lo que distingue el rechazo por identidad del vencimiento.
- AP1154 y G11 operativo · NO EJECUTADOS. El caso cubre la generación de
  autoridad con una clave efímera y un registro de control de laboratorio.
  Quedan la reconciliación de cuentas eliminadas, permisos y efectos de
  aviso, la custodia independiente y la apertura autorizada. La revocación
  del fixture usa la secuencia SQL sobre la tabla migrada. La prueba
  transaccional anterior cubre el uso real del guard y su función de revocación.

## Custodia separada y reconciliación de una sesión ficticia

El 16 de diciembre de 2026 UTC se repitieron los dos comandos de recuperación
sobre `fcd701f6522af05b41fc9f2d52b3b53ac3cdb467`, base `296c621`. Pasaron
PostgreSQL 18.7 Docker AMD64 y ARM64 emulado. El laboratorio aplicó las
migraciones de usuarios y calendarios, sesiones y autoridad de escritura.

El origen guardó la copia y los WAL en un volumen dedicado. Una instancia
distinta escribió y sincronizó un comprobante Ed25519 de la revocación de
la sesión y de la generación confirmada, en otro volumen. Tras retirar el
contenedor de origen, el verificador leyó ese volumen en modo de solo
lectura. Rechazó una edición del comprobante y el uso bajo otro ámbito.

La restauración leyó la copia y el WAL en modo de solo lectura en un
contenedor sin red. Recuperó la generación 0 y una sesión ficticia activa
que había sido revocada después del punto de restauración. El control
externo conservó la generación 1. Se aplicó la revocación del comprobante
a la sesión exacta, la sesión de control siguió activa y repetir la
operación afectó cero filas. El ensayo también volvió a rechazar la
atestación de la identidad anterior. La autoridad restaurada conservó
su generación y la aplicación quedó fuera del ensayo.

- AP543 · PASS local del replay al punto `0/3000110` después de retirar
  el origen. La línea temporal cambió de 1 a 2.
- AP545 · PARTIAL. Se reconcilió una revocación de sesión antes de exponer
  la base. Quedan vínculos, lectura de la aplicación después de reconciliar
  y el procedimiento íntegro de recuperación.
- AP546, AP1154 y G11 operativo · NO EJECUTADOS. Los dos volúmenes
  permanecen en el mismo host de laboratorio. Quedan las bajas de cuenta,
  borrados y avisos, la custodia en otro dominio de fallo, el control
  operativo y la escritura autorizada hasta el commit durable.

Las tres marcas de resultado son `AUTHORITY_PITR_STALE_PROOF_REJECTED`,
`AUTHORITY_JOURNAL_SURVIVED_SOURCE_REMOVAL` y
`AUTHORITY_SESSION_RECONCILED`. El ensayo retiró los contenedores y
volúmenes ficticios que creó.

### Reconciliación del vínculo de colaboración

La extensión de `077bfb64059f762d38895eb6f616c80fd6bddb57`, base
`296c621`, aplica también la migración de vínculos y su restricción de
revisión. Se ejecutó el 16 de diciembre de 2026 UTC mediante los dos
comandos del ensayo anterior en PostgreSQL 18.7 Docker AMD64 y ARM64
emulado. Ambos produjeron `AUTHORITY_LINK_RECONCILED`.

El comprobante firmado incorpora la identidad del vínculo, el propietario,
el asistente y la revisión revocada. El arranque restaurado recuperó la
sesión activa y el vínculo activo de revisión 1. Antes de reaplicar el
comprobante, se ensayó una revisión incompatible. La reconciliación denegó
el cambio y afectó cero sesiones y cero vínculos. Con la revisión válida
reaplicó ambas revocaciones en PostgreSQL, dejó el vínculo destinatario en
`REVOKED:2`, y conservó el vínculo de control en `ACTIVE:1`. La repetición
volvió a afectar cero filas. La aplicación siguió fuera del entorno
restaurado.

AP545 conserva evidencia local parcial para sesiones y vínculos. Quedan la
verificación por las rutas reales de la aplicación antes de abrir acceso,
la reconciliación integral de relaciones y avisos, y la validación
operativa. AP546, AP1154 y G11 operativo siguen NO EJECUTADOS.

### Lecturas HTTP desde PostgreSQL restaurado

El modo de verificación de aplicación usa la copia ya reconciliada.
Durante el replay PostgreSQL escucha en un socket privado del contenedor.
Después de reconciliar, reinicia con un socket Unix compartido con el
verificador y autenticación SCRAM de laboratorio. Docker conserva la red
deshabilitada y las rutas HTTP escuchan únicamente en el loopback del
verificador. La prueba usa como reloj fijo la hora observada en la base
recién restaurada.

```powershell
$verificador = docker image inspect agenda-t029-verify:arm64-c6dc180 --format '{{.Id}}'
node infra/recovery/local/verify-stale-authority.mjs linux/amd64 $verificador
node infra/recovery/local/verify-stale-authority.mjs linux/arm64 $verificador
```

El 16 de diciembre de 2026 UTC el ensayo pasó sobre
`7781664dd1d5a10bffe33607708920e57ae05d2a`, base `296c621`, PostgreSQL
18.7 Docker AMD64 y ARM64 emulado. Ambos restauraron al LSN `0/3002048`. El modo de aplicación ejecutó las 74
migraciones SQL del repositorio. Se usó la imagen local ARM64 del
verificador `sha256:066e6a37b8baf101abd51d5884db83fa5719af5367661fc95db963ae6db2d6dc`
en ambas ejecuciones. Los archivos de backend se montaron desde el
checkout probado en modo de solo lectura. Se comprobó la coincidencia
del esquema, las migraciones y el archivo de bloqueo con la base de la
imagen del verificador.

- La sesión revocada devolvió 401 al pedir su lista de sesiones. La
  sesión de control del mismo titular devolvió 200 y una sola sesión
  activa.
- La sesión del asistente desvinculado devolvió 200 en su lista de
  sesiones y 404 sin cuerpo en la lista y detalle de la agenda asignada.
  El otro asistente devolvió 200 y obtuvo la cita ficticia que seguía
  asignada.
- Las dos ejecuciones emitieron `AUTHORITY_RECOVERED_ROUTES_DENIED`.
  También se verificó en AMD64 el modo anterior sin imagen de aplicación.

AP545 queda verificado en esos flujos locales de sesiones y vínculos con
los routers del backend. La recuperación completa, la reapertura
operativa, la custodia en otro host y la cota hasta el commit durable
siguen pendientes. Se retiraron los recursos ficticios del ensayo.

### Avisos vencidos y resultado de entrega incierto

El modo con verificador de aplicación ejecuta también este caso. Se probó el
16 de diciembre de 2026 UTC sobre
`47be11db0d27e146e38b139ab9d6a3e8cc498a56`, con la misma base, imagen de
verificación y 74 migraciones del ensayo HTTP. PostgreSQL 18.7 en Docker
AMD64 y ARM64 emulado restauró una cola ficticia con tres avisos. El LSN
fue `0/3004EF8` en AMD64 y `0/4004EF8` en ARM64 emulado. Uno
venció durante el ensayo. Otro tenía registrado un intento de entrega
posterior al punto restaurado, con resultado desconocido. El tercero
seguía pendiente y futuro.

- El comprobante firmado conserva la fecha del primer vencimiento y la
  marca del intento incierto asociadas a sus identificadores. Una fecha
  incompatible fue rechazada sin alterar la cola.
- El aviso vencido conservó su fila y quedó cancelado tanto en
  `scheduled_reminders` como en `reminder_outbox`. El aviso de resultado
  incierto recuperó `delivery_attempted_at` y quedó sin marca de
  entrega confirmada. El aviso futuro de control quedó pendiente.
- Repetir la reconciliación afectó cero filas. Los dos primeros avisos
  quedaron fuera del conjunto preliminar de candidatos del ensayo. La
  aplicación solamente verificó rutas de lectura después de
  reconciliar. El proveedor de avisos quedó fuera del entorno de prueba.

Ambas ejecuciones emitieron `AUTHORITY_REMINDERS_RECONCILED` y
`AUTHORITY_RECOVERED_ROUTES_DENIED`. AP1193 queda verificado para este
ensayo local de vencimiento. Siguen pendientes la deduplicación con un
proveedor, la reapertura operativa, AP546, AP1154 y G11. El ensayo retiró
sus contenedores y volúmenes ficticios.

### Dispositivos push revocados

El ensayo del 16 de diciembre de 2026 UTC pasó sobre
`c94be76cdd2a23df8cb92a7182329fe6ed962560`, base `296c621`, con
PostgreSQL 18.7 Docker AMD64 y ARM64 emulado y las 74 migraciones. Usó el
comando con imagen de aplicación descrito en las lecturas HTTP.
Ambas restauraciones llegaron al LSN `0/3004EF8`. El modo básico sin
imagen de aplicación también pasó en AMD64.

- Antes de reconciliar, la restauración devolvió tres dispositivos
  ficticios activos. Al reconciliar la sesión revocada, el trigger de la
  migración anuló su dispositivo y retiró sus cuatro campos de token.
- El registro firmado en el volumen separado conservó el identificador
  del dispositivo revocado explícitamente, su sesión, titular, evento
  de auditoría y hora. Alterar el identificador invalidó la firma. Con
  el registro válido, el SQL del ensayo rechazó al titular incorrecto
  sin cambios. En el ámbito acreditado retiró los campos del token y
  registró una única revocación. Reaplicar el evento afectó cero filas.
- El router móvil real devolvió 401 para la sesión revocada y 204 en
  dos repeticiones autenticadas de la revocación explícita. El
  dispositivo de otro titular con el mismo identificador lógico quedó
  activo. PostgreSQL conservó una sola entrada de auditoría del evento.

Marcadores `AUTHORITY_PUSH_RECONCILED` y
`AUTHORITY_RECOVERED_PUSH_ROUTES`. La evidencia amplía AP545 local a
estos dos caminos de revocación. El ensayo usa datos ficticios y red
deshabilitada. Quedan pendientes la custodia en otro host, AP546,
AP1154, G11 operativo y la cota hasta el commit durable.

## Orden de bloqueos y superficie de operaciones

Inventario diferencial del código de aplicación en `296c621`. Las pruebas
y herramientas del laboratorio quedan fuera del recuento. Hay 46 llamadas
directas en 36 archivos bajo `apps/backend/src`. Las referencias de esta
tabla corresponden a esa base.

| Área | Llamadas | Archivo y líneas de la llamada |
| --- | --- | --- |
| Agenda y recurrencias · A05/A05-T | 20 | `appointment-completion.ts:118`, `appointment-soft-delete.ts:138`, `categories.ts:72,189,267`, `civil-appointment-dates.ts:76`, `civil-appointment-deletion.ts:64`, `civil-appointment-edit.ts:90`, `civil-appointment-privacy.ts:69`, `civil-appointment-service.ts:107`, `civil-cancellation.ts:58`, `civil-completion.ts:61`, `civil-historical-correction.ts:78`, `civil-series-drafts.ts:63,203,279`, `custom-modalities.ts:72`, `historical-correction.ts:81`, `timed-appointment-mutation.ts:172`, `timed-appointment-service.ts:150` |
| Colaboración y aprobación · A06 | 15 | `appointment-assignment-removal.ts:80`, `appointment-assignments.ts:79`, `appointment-change-requests.ts:141,279`, `appointment-comments.ts:197`, `appointment-privacy.ts:143,307`, `approval-challenges.ts:446`, `approval-text-mutation.ts:100`, `assignment-acknowledgments.ts:181`, `assignment-completion.ts:123`, `assistant-invitations.ts:83,157`, `delegated-appointment-create.ts:67`, `delegated-civil-create.ts:54` |
| Avisos y registro de dispositivos · A06/M02 | 8 | `assignment-reminder-confirmation.ts:125`, `general-reminder-preferences.ts:57`, `initial-reminder-batch.ts:61`, `push-devices.ts:60`, `reminder-service.ts:103,216`, `reminder-worker.ts:196,238` |
| Sesión · A04 | 1 | `session-http.ts:288` |
| Coordinación NLU · ML08 | 2 | `ml-coordinator.ts:78,127` |

En 35 llamadas hay bloqueos SQL explícitos anteriores en el mismo
cuerpo de función. Ocho adquieren los bloqueos mediante `lockScope`,
`lockRows`, `lockContext`, `lockWork` o `authorizedScope`.
Las otras tres pasan por `authenticateAccessToken`, que bloquea
`auth_sessions` y actualiza `last_activity_at`. Dentro del total,
`applyApprovedTextChange` vuelve a solicitar el guard en la
transacción cuyo validador externo ya lo adquirió. La adquisición inicial
de autoridad queda detrás de bloqueos en las otras 45 entradas directas.
Antes de habilitar escrituras, revisar el orden por consumidor y distinguir
la identificación preliminar de la revalidación de sesión que toma bloqueo.

| Camino revisado fuera de las llamadas directas | Hallazgo y cobertura |
| --- | --- |
| Autenticación y lectura condicional | La búsqueda del detalle consulta la fila por titular y revalida la sesión antes de evaluar la etiqueta. Se verificó 200 y 304 para el titular, 404 para otra cuenta y 401 tras la revocación. No hay evidencia de restauración de sesiones o vínculos de terceros en este caso. |
| Actividad de sesión al denegar una creación | En el ensayo ficticio la creación quedó denegada, sin cita, recibo, auditoría, recordatorio ni outbox. La hora de actividad de la sesión avanzó de 18:00 a 18:01 UTC y los vencimientos no cambiaron. La actualización sucede en la autenticación previa de la misma transacción. Resolver su tratamiento con A04 antes de acreditar la condición de ausencia completa de mutaciones. |
| Cierre y revocación de sesiones y de dispositivos push | Son caminos separados de contención e independientes del guard de negocio. `c94be76` verifica la reconciliación local de la revocación por sesión y la revocación explícita de un dispositivo, con control de otro titular y una auditoría del evento. |
| Emisión, reenvío e invalidación de aprobaciones | Inspección estática. La configuración de aprobación del servidor es condicional. La emisión y el reenvío escriben el estado del desafío y pueden solicitar el envío fuera de su transacción. La confirmación de negocio sí consulta la autoridad. Falta validar las tres operaciones previas con el contrato de A06 y simular la caída de protección sin proveedores reales. |
| Reservas y envío de recordatorios | Reserva y revalidación toman los bloqueos de trabajo antes del guard. La revalidación termina en `dispatch-unavailable` si la reserva es válida. Queda la prueba de entrega incierta y deduplicación tras recuperación. |
| NLU y sincronización | Admisión y cancelación NLU consultan la autoridad después del bloqueo del ámbito. El acceso a efectos de ejecución y la cobertura de sincronización requieren verificación con sus módulos. |

El 16 de diciembre de 2026 UTC se ejecutó en Windows con PostgreSQL 18.7,
Docker AMD64 y ARM64 emulado, después de aplicar 74 migraciones en cada
base sintética. El ensayo aislado verificó las dos rutas de agenda de
`8736db3cbbad2718fdca9302fd53cf93fb5069d2`. Se observó el avance de
actividad con un diagnóstico temporal que se retiró de la prueba versionada.

```powershell
pnpm test:integration -- apps/backend/tests/rpo-agenda-boundary.integration.test.ts --reporter=verbose
```

## Límite observado con réplica síncrona

El ensayo `107537696c67a804564a60ba10611cdc1b9f908c`, base `296c621`,
usó PostgreSQL 18.7 en Docker AMD64 y ARM64 emulado el 16 de diciembre
de 2026 UTC. Cada contenedor usó un socket privado y una base desechable
con `fsync=on`. Se configuró una réplica síncrona ficticia ausente para
observar el estado del primario durante la espera.

| Caso | AMD64 | ARM64 emulado |
| --- | --- | --- |
| Control previo al commit con `transaction_timeout=250ms` | Timeout y rollback | Timeout y rollback |
| Commit en `SyncRep` con `transaction_timeout=2s` | Espera observada a 2.103 ms y registro de commit en WAL hasta `0/17A1200` | Espera observada a 2.135 ms y registro de commit en WAL hasta `0/17A1208` |
| Commit en `SyncRep` con `statement_timeout=1s` | Espera observada a 1.102 ms | Espera observada a 1.140 ms |
| Cancelar la espera y reiniciar el proceso sin checkpoint | Advertencia y las dos filas de commit recuperadas | Advertencia y las dos filas de commit recuperadas |

La confirmación local precedió al reconocimiento síncrono. La cancelación
de la espera produjo una advertencia y PostgreSQL completó el comando
`COMMIT` aun con cero reconocimientos de réplica. El reinicio mantuvo el
`tmpfs` del contenedor. La cota extremo a extremo sigue pendiente. Esta
evidencia descarta usar la finalización de un comando, un timeout o una
espera síncrona por sí solos para habilitar escrituras ordinarias.
[PostgreSQL 18.7, escritura de WAL y espera síncrona](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/access/transam/xact.c#L1380-L1492) · [PostgreSQL 18.7, cancelación de la espera](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/replication/syncrep.c#L275-L309)

```powershell
$probe = (Resolve-Path -LiteralPath 'infra/recovery/local/verify-sync-commit-boundary.sh').Path
$image = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
foreach ($platform in 'linux/amd64', 'linux/arm64') {
    docker run --rm --label 'agenda.ticket=T-032' --platform $platform --pull never --network none --user postgres --tmpfs '/work:rw,size=512m,mode=1777' --mount "type=bind,source=$probe,target=/probe.sh,readonly" --entrypoint bash $image -ec 'set -o pipefail; tr -d "\r" </probe.sh | bash'
    if ($LASTEXITCODE -ne 0) { throw "Falló el ensayo en $platform" }
}
```

## Demora en la sincronización del WAL local

El ensayo `9f61cb944a0f8b3187f10c4e2d7b1012266ebadb`, base `296c621`,
pasó el 16 de diciembre de 2026 UTC con PostgreSQL 18.7 en Docker AMD64
y ARM64 emulado. Usó `fsync=on`, `wal_sync_method=fdatasync`,
`synchronous_commit=local` y cero réplicas. Una biblioteca de prueba
demoró `fdatasync` para un solo escritor y solo para un archivo
de `pg_wal`. Todos los datos fueron ficticios y la red quedó deshabilitada.

| Caso | AMD64 | ARM64 emulado |
| --- | --- | --- |
| Control antes del commit con `transaction_timeout=300ms` | Timeout y rollback | Timeout y rollback |
| `COMMIT` con `transaction_timeout=2s` | `WalSync` a 2.019 ms de transacción, WAL pendiente y fila invisible | `WalSync` a 2.445 ms de transacción, WAL pendiente y fila invisible |
| Liberar la sincronización y reiniciar PostgreSQL sin checkpoint | `COMMIT` en WAL hasta `0/17A1210`, fila recuperada | `COMMIT` en WAL hasta `0/17A1218`, fila recuperada |

El tiempo se midió desde el inicio de la transacción. En ambos casos
el commit local completó después de su timeout, incluso sin espera de
réplica. PostgreSQL reinició en el mismo `tmpfs`. La prueba cubre el
comportamiento del timeout ante una demora inducida. No mide latencia
de almacenamiento físico ni establece un límite de commit.
[PostgreSQL 18.7, sincronización del WAL](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/access/transam/xlog.c#L8158-L8200)

```powershell
$compilers = [ordered]@{
    'linux/amd64' = 'gcc:14-bookworm@sha256:a689e29bc3adf4663ef9a141d23081252764d1319c63f591a027bd6fd676f4c1'
    'linux/arm64' = 'gcc:14-bookworm@sha256:66035d353338cb93b64f621393dc6fecde85258651ca454f0cf36ff2639b1352'
}
$postgres = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$source = (Resolve-Path -LiteralPath 'infra/recovery/local/wal-flush-delay.c').Path
$probe = (Resolve-Path -LiteralPath 'infra/recovery/local/verify-local-wal-flush.sh').Path
$scratch = Join-Path ([System.IO.Path]::GetTempPath()) ('agenda-t032-flush-' + [guid]::NewGuid())
[System.IO.Directory]::CreateDirectory($scratch) | Out-Null
$binary = Join-Path $scratch 'wal-flush-delay.so'
try {
    foreach ($platform in $compilers.Keys) {
        docker pull --platform $platform $compilers[$platform]
        if ($LASTEXITCODE -ne 0) { throw "No se obtuvo el compilador para $platform" }
        docker run --rm --label 'agenda.ticket=T-032' --platform $platform --network none --pull never --mount "type=bind,source=$source,target=/wal-flush-delay.c,readonly" --mount "type=bind,source=$scratch,target=/out" --entrypoint gcc $compilers[$platform] -std=c17 -Wall -Wextra -Werror -O2 -fPIC -shared -o /out/wal-flush-delay.so /wal-flush-delay.c
        if ($LASTEXITCODE -ne 0) { throw "Falló la compilación en $platform" }
        docker run --rm --label 'agenda.ticket=T-032' --platform $platform --network none --pull never --user postgres --tmpfs '/work:rw,size=512m,mode=1777' --mount "type=bind,source=$binary,target=/wal-flush-delay.so,readonly" --mount "type=bind,source=$probe,target=/probe.sh,readonly" --entrypoint bash $postgres -ec 'set -o pipefail; tr -d "\r" </probe.sh | bash'
        if ($LASTEXITCODE -ne 0) { throw "Falló el ensayo en $platform" }
    }
} finally {
    if (Test-Path -LiteralPath $binary) { Remove-Item -LiteralPath $binary }
    Remove-Item -LiteralPath $scratch
}
```

## Cadena WAL completa antes de restaurar

El ensayo `21f6d576a8719aad288992ab6211d4152c9f8686`, base `296c621`,
pasó el 16 de diciembre de 2026 UTC con PostgreSQL 18.7 en Docker AMD64
y ARM64 emulado. Se usó el comando con imagen de aplicación descrito
en la sección de lecturas HTTP. El modo básico sin esa imagen también
pasó en AMD64.

El verificador obtuvo de `backup_label` el segmento de inicio. Validó
tres archivos consecutivos de 16 MiB en la línea temporal original y
leyó los registros WAL desde el inicio requerido hasta el marcador.
El campo firmado `walChainSha256` ahora se deriva de los nombres y
SHA-256 de los tres segmentos en orden. `pg_verifybackup` comprobó la
copia base. La comprobación de la cadena archivada ocurrió antes del
arranque de la instancia recuperada. [PostgreSQL 18, lectura de rangos con pg_waldump](https://www.postgresql.org/docs/18/pgwaldump.html)

| Variante | AMD64 | ARM64 emulado |
| --- | --- | --- |
| Cadena original intacta | PITR al LSN `0/4004EF8` y rutas autorizadas verificadas | PITR al LSN `0/4004EF8` y rutas autorizadas verificadas |
| Segmento intermedio ausente en una copia de laboratorio | Cadena rechazada con el segmento final intacto | Cadena rechazada con el segmento final intacto |
| Cabecera del segmento intermedio alterada en una copia de laboratorio | SHA-256 distinto y fallo de lectura incluso con la huella recalculada | SHA-256 distinto y fallo de lectura incluso con la huella recalculada |

En el modo básico se alcanzó el LSN `0/4000110`. Los tres ensayos
emitieron `AUTHORITY_WAL_CHAIN segments=3 missing=denied corrupt=denied
marker=unchanged`. Los ensayos de aplicación volvieron a comprobar
sesiones, vínculos, avisos y dispositivos push en la copia íntegra
reconciliada. La prueba cubre una línea temporal en volúmenes separados
del mismo host. La custodia operativa y la cota de commit siguen
pendientes.

## Hora recuperable acreditada por un marcador confirmado

El ensayo `651c2f5d4147b6fc2371bff2cba724f7393d963b`, base `296c621`,
pasó el 16 de diciembre de 2026 UTC con PostgreSQL 18.7 en Docker
AMD64 y ARM64 emulado. Se usó el comando con imagen de aplicación de
la sección de lecturas HTTP. El modo básico sin esa imagen también pasó
en AMD64 al LSN `0/4006E30`.

En una transacción técnica se registró un identificador ficticio, la
generación de autoridad y la hora de PostgreSQL tomada antes del commit.
`pg_waldump` acreditó el commit de esa transacción en el WAL archivado
antes del punto elegido. Tras restaurar, el verificador exigió el mismo
identificador, generación y hora. La atestación de prueba tomó esa hora
conservadora como punto recuperable y vinculó el identificador como
`restoreProofId`.

El origen confirmó otro marcador técnico más reciente de la misma
generación. Su commit estaba después del LSN elegido y la fila no apareció
al restaurar. El ensayo conservó como hora recuperable la del primer
marcador. Los ensayos con las rutas reales llegaron al LSN `0/400DC90`
en AMD64 y `0/400DC98` en ARM64. Ambos emitieron
`AUTHORITY_RECOVERABLE_MARKER confirmed=1 newer=outside`. También
pasaron las comprobaciones anteriores de cadena, sesiones, vínculos,
avisos y dispositivos push.

AP1189 conserva evidencia local parcial. El caso acredita el punto
recuperable de una copia concreta en el mismo host. Quedan pendientes
el límite hasta el commit durable de negocio y la certificación operativa
del RPO.

## Pérdida de la conexión antes de sincronizar el WAL

El ensayo `1f7de4250d4030fc52945036086a939eeaf9eca3`, base `296c621`,
pasó el 16 de diciembre de 2026 UTC con PostgreSQL 18.7 en Docker AMD64
y ARM64 emulado. Usó el comando de la sección de sincronización local,
con cero réplicas, socket privado y datos ficticios.

Una vez vencido el límite de transacción de 2 segundos, un observador
independiente confirmó que el escritor seguía en `WalSync` y su fila
seguía invisible. El registro de commit del XID ya se podía leer del
WAL, aunque PostgreSQL reportaba la sincronización pendiente. La prueba
terminó únicamente el proceso escritor verificado mediante `SIGKILL`.
El marcador de entrada a la llamada real `fdatasync` siguió ausente y
el cliente perdió la conexión antes de recibir `COMMIT`.

| Arquitectura | Edad observada de la transacción | Resultado tras la recuperación del servidor |
| --- | --- | --- |
| AMD64 | 2.072 ms | Fila ficticia recuperada |
| ARM64 emulado | 2.345 ms | Fila ficticia recuperada |

En ambos ensayos, `RPO_WAL_FLUSH_DISCONNECTED` registró
`sync_started=0`, `client_commit=0` y `recovered_row=3`. PostgreSQL se reinicializó y
releyó el WAL en el mismo `tmpfs`. La prueba cubre la terminación de un
proceso en el mismo host y conserva el carácter incierto de la respuesta
al cliente. Si se pierde la conexión, la operación requiere conciliación
por su clave de idempotencia antes de repetirla. La terminación del
proceso por sí sola deja pendiente la cota y el aborto seguro exigidos
para la admisión. [PostgreSQL 18, recuperación tras la caída de un proceso](https://www.postgresql.org/docs/18/runtime-config-error-handling.html#GUC-RESTART-AFTER-CRASH)

## Estado de evidencia conservado al revocar

El cambio `e71f2d153dbeea497fc3183a64624b34ca0f7fb3`, base
`1e9bf20`, añade una migración para conservar la época, la secuencia y
la hora recuperable de la última evidencia. El digest y su vencimiento
se guardan juntos y requieren ese conjunto. La revocación elimina
ambos campos e incrementa la generación en una sola operación
transaccional, conservando la época, la secuencia y la hora recuperable.

El 16 de diciembre de 2026 UTC, en Docker AMD64 y ARM64 emulado con
PostgreSQL 18.7, se probó la migración sobre una fila ficticia con
generación 7 y revocación anterior. Conservó los dos valores y los
campos nuevos quedaron vacíos. En una base nueva, `prisma migrate deploy`
aplicó 75 migraciones y
`prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`
confirmó la paridad de Prisma.

`pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts apps/backend/tests/rpo-agenda-boundary.integration.test.ts apps/backend/tests/agenda-rpo-rollback.integration.test.ts`
pasó los 27 casos en cada arquitectura. PostgreSQL rechazó ocho
combinaciones inválidas. El ensayo de revocación confirmó el aumento
de generación, la invalidación y la conservación de los tres campos.
La admisión siguió denegada incluso con una fila de prueba completa.

Este registro local se usa en el ensayo de continuidad. La instalación
y renovación de evidencia y la garantía hasta el commit durable
siguen pendientes.

## Continuidad de la evidencia tras restaurar una copia anterior

El cambio `0514b8f361e822aa305cac820fc5cb15df4c3a60`, base
`1e9bf20`, compara la atestación firmada con el último punto
conservado fuera de la base. Exige coincidencia de época y generación,
una secuencia estrictamente superior y una hora y posición WAL que
no retrocedan. Un registro externo ausente o incompatible impide
verificar la continuidad. La misma secuencia nunca prolonga la vigencia.

El 16 de diciembre de 2026 UTC pasó
`pnpm exec vitest run apps/backend/tests/rpo-evidence.test.ts`
con 29 casos. También pasó
`node infra/recovery/local/verify-stale-authority.mjs <plataforma>`
en PostgreSQL 18.7 Docker AMD64 y ARM64 emulado, con PITR a
`0/40078B8`. La base restauró la secuencia 1. El registro firmado,
leído de su volumen después de retirar el origen, conservó la
secuencia 2 y la posición del marcador posterior. Alterar la
secuencia del registro invalidó su firma.

Una atestación con firma válida reutilizaba el punto antiguo bajo la
secuencia 2. Compararla solo con la referencia restaurada la habría
validado. Al contrastarla con el registro externo, el verificador la
rechazó en ambas arquitecturas y emitió
`AUTHORITY_EXTERNAL_CURSOR_REPLAY_DENIED`. Este ensayo usa una
época de laboratorio y volúmenes separados en el mismo host. El
guard de escritura conserva la denegación.

## Registro transaccional de evidencia publicada

El cambio `7c4fa7067a4601458c6ddccd441867eb27fe2592`, base `1e9bf20`,
registra la atestación local solo cuando coincide con el punto ya publicado
en custodia externa. Toma el bloqueo exclusivo antes de leer identidad,
generación y hora de PostgreSQL. Comprueba la firma, la continuidad con el
punto anterior, el digest publicado, la vigencia y el límite del WAL local
sincronizado. Conserva la revocación de la fila y la denegación de escrituras
de negocio. [Identidad del clúster](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-CONTROLDATA) · [Controles WAL de PostgreSQL](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-ADMIN-BACKUP)

El 16 de diciembre de 2026 UTC,
`pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts apps/backend/tests/rpo-agenda-boundary.integration.test.ts apps/backend/tests/agenda-rpo-rollback.integration.test.ts`
pasó 28 casos en Docker AMD64 y ARM64 emulado, con PostgreSQL 18.7,
75 migraciones y datos ficticios. El ensayo dirigido rechaza un clúster ajeno,
un digest distinto y un WAL posterior al sincronizado.
También rechaza una atestación que caducó mientras esperaba el bloqueo.
Dos conexiones que registran el mismo punto obtienen una sola actualización.
Al revocar se invalida el digest y se rechaza la generación anterior.
La prueba firma atestaciones ficticias y suministra los puntos de la
custodia. Queda pendiente conectar la lectura autenticada de esa custodia
al proceso operativo del verificador.

## Registro desde una custodia autenticada

El cambio `3e9fafa82ebcbde6d3220f6e6f0c142f07237bd9`, base `1e9bf20`,
exige dos claves Ed25519 distintas. El emisor firma la atestación y la
custodia firma el punto anterior y el digest de la atestación publicada.
PostgreSQL registra el punto después de verificar ambas firmas, la
continuidad de la evidencia y la vigencia bajo bloqueo exclusivo. Un recibo
alterado, otro digest y el uso de una sola clave se rechazan.

El 16 de diciembre de 2026 UTC se ejecutó
`node infra/recovery/local/verify-stale-authority.mjs <plataforma> <imagen-local-del-verificador>`.
PostgreSQL 18.7 aplicó 75 migraciones, verificó el respaldo,
comprobó en el WAL el commit de un marcador ficticio y archivó los segmentos
hasta su posición. Un contenedor separado leyó la publicación de un volumen
de solo lectura y recibió las claves públicas por separado. Un rol SQL
desechable registró la secuencia 2 al LSN `0/50000F0` en AMD64 y ARM64
emulado. La firma alterada y el registro repetido se rechazaron. La fila
conservó la revocación y el guard denegó escrituras de negocio.
La recuperación con rutas HTTP pasó en AMD64 al LSN `0/4010DE0` y en ARM64
emulado al LSN `0/400E660`. En ambos se recuperó la secuencia 1, se rechazó
reutilizar la 2 y pasaron los controles de sesiones, vínculos y avisos.
En AMD64 pasaron también el modo de recuperación sin imagen y los 28 casos
de las tres suites de integración de autoridad, agenda y reversión de
actividad de sesión.

El ensayo usa un archivo firmado y volúmenes separados en el mismo host.
Quedan pendientes la renovación sostenida de la evidencia, el commit de
negocio y la validación operativa de G11.

## Renovación local y orden de revocación

El cambio `0c017e49f55b73e4fead60fb73f16dc86ce3419a`, base `1e9bf20`,
enlaza el recibo con el digest de la publicación anterior. El registrador
comprueba ese digest cuando coincide con el punto que conserva PostgreSQL.
Una vigencia previa agotada impide modificar sus metadatos.

El publicador de laboratorio conserva cada archivo de evidencia en el volumen
externo. Bajo bloqueo de archivos comprueba el predecesor, sincroniza los
datos y sustituye por renombrado el enlace a la publicación vigente. El lector
opera sobre el volumen de solo lectura. En un ensayo con dos publicadores
concurrentes, solo uno instaló la secuencia 2. La secuencia 3 se publicó a
continuación y se conservó el archivo anterior. Al simular una interrupción
entre guardar un archivo y actualizar el enlace, se rechazó un reintento con
otro contenido y se completó el reintento idéntico.

El 16 de diciembre de 2026 UTC
`pnpm test:integration -- apps/backend/tests/rpo-write-authority.integration.test.ts apps/backend/tests/rpo-agenda-boundary.integration.test.ts apps/backend/tests/agenda-rpo-rollback.integration.test.ts`
pasó 31 casos en PostgreSQL 18.7 Docker AMD64, con 75 migraciones y datos
ficticios. Con conexiones separadas y espera observada en PostgreSQL, si la
renovación obtuvo el bloqueo primero, la revocación posterior invalidó la
evidencia y conservó la secuencia 3. Si la revocación entró primero, la
renovación se rechazó y se conservó la secuencia 2. También se rechazaron
un digest previo diferente y una renovación tras caducar el punto anterior.

El ensayo `node infra/recovery/local/verify-stale-authority.mjs <plataforma> <imagen-local-del-verificador>`
registró las secuencias 2 y 3 desde dos marcadores archivados en Docker AMD64
y ARM64 emulado. El punto de la secuencia 3 fue `0/6000368` y `0/7000330`,
respectivamente. Se rechazó la secuencia 2 una vez sustituida y se conservó
la denegación de escrituras de negocio. Tras el PITR a `0/4010DE0` y
`0/50530D0`, la base volvió a la secuencia 1 y el registro externo
conservó la 3. Pasaron el rechazo de la atestación anterior y los
controles HTTP de sesiones, vínculos y avisos en ambas arquitecturas.

## Reconciliación del borrado lógico de una cita

El cambio `c6d6387cd583e5197e2fa2499d53e490da8f3f06`, base `1e9bf20`,
introduce un caso local con una cita objetivo y otra de control. En el clúster
ficticio, la cita objetivo se elimina después del punto de restauración.
El diario firmado conserva identificadores, versión, hora y digest de la
solicitud, sin contenido de la cita. El orquestador del ensayo rechaza un
cambio de cita en el diario antes de crear el destino de recuperación.

La copia restaurada devuelve inicialmente la versión 1 compartida con
la asignación y el aviso pendientes. La reconciliación vuelve a aplicar
el borrado lógico como versión 2 privada, retira la asignación, cancela
el aviso pendiente y reconstruye la auditoría, el comprobante y la
revisión. Rechaza un titular, una versión o un aviso incompatibles.
La segunda aplicación del mismo evento conserva una sola auditoría
de cada tipo, un comprobante y una revisión. Tras reconciliar, la
ruta de detalle devuelve 404 al asistente autorizado y el listado
solo conserva la cita de control, cuyo detalle devuelve 200.

El 16 de diciembre de 2026 UTC,
`node infra/recovery/local/verify-stale-authority.mjs <plataforma> <imagen-local-del-verificador>`
pasó con PostgreSQL 18.7 y 75 migraciones. El PITR fue a `0/400EF98` en
AMD64 y a `0/50103C0` en ARM64 emulado.
También pasó el modo básico AMD64 sin imagen. Es evidencia local parcial
de AP1154 sobre una cita ficticia. Quedan las bajas de cuentas, otros
tipos de cita, la reapertura y G11 operativo.

## Conciliación de una respuesta de commit perdida

El ensayo `9732f66992b4e55ba865259773bfb8eaf17c7f7e`, base `1e9bf20`,
usa el comando de la sección de sincronización local con PostgreSQL 18.7.
Una transacción ficticia registra el cambio, el comprobante con su XID y una
entrada de outbox. Mientras el escritor espera en `WalSync`, una conexión
independiente observa los tres efectos invisibles y conserva el resultado
como indeterminado. Tras perder la conexión cliente y reiniciar PostgreSQL
en el mismo directorio, el observador comprueba el estado del XID y el
comprobante asociado con la solicitud.
[PostgreSQL 18, estado de transacciones recientes](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-PG-SNAPSHOT)

La lectura confirma la solicitud dos veces sin crear más registros.
Si cambia el contenido de la solicitud, devuelve conflicto. Si falta el
comprobante o cambia la línea temporal que se esperaba, conserva el
resultado indeterminado. Una transacción abortada por timeout, sin
comprobante ni efectos, quedó clasificada como revertida. Solo se
observó una entrada de outbox para la escritura confirmada.

El 16 de diciembre de 2026 UTC, el ensayo pasó en Docker AMD64 y ARM64
emulado. Se observó la espera del escritor desconectado a los 2.056 ms
y 2.106 ms de iniciada la transacción, respectivamente.
Los datos son ficticios y el WAL está en `tmpfs`. Se verificó la
reconciliación en el mismo directorio de datos tras la caída de un
proceso. La reutilización de XID tras restaurar otro clúster, la custodia
externa de la identidad del intento, el envío de avisos y la cota hasta
el commit durable siguen pendientes de verificación.

## Límite observado al confirmar una transacción preparada

El ensayo `d8916f9b3074352db69911d103d6bf9809d42c0a`, base `1e9bf20`,
usa el comando de sincronización local de este runbook sobre PostgreSQL
18.7. Habilita cuatro transacciones preparadas solo en el clúster
desechable y usa tres filas ficticias por solicitud, una de negocio,
una de comprobante y una de outbox.
[PostgreSQL 18, transacciones preparadas](https://www.postgresql.org/docs/18/sql-prepare-transaction.html)

En el control, una transacción preparada conservó su bloqueo compartido
de autoridad y sus tres filas permanecieron invisibles. Una conexión
distinta esperó el plazo ficticio y ejecutó `ROLLBACK PREPARED` sin
haber ordenado el commit. La consulta de reconciliación confirmó
la reversión y un bloqueo exclusivo sobre la fila volvió a estar
disponible.

En la otra transacción se ordenó `COMMIT PREPARED` con
`statement_timeout=2s`. El inyector detuvo la sincronización local del
WAL del proceso que confirmaba. Una conexión distinta observó el
plazo superado, las filas todavía invisibles y el bloqueo de autoridad
retenido. La confirmación terminó tras soltar la sincronización. El
WAL contenía el registro `COMMIT_PREPARED` del XID preparado y la consulta
de reconciliación confirmó la escritura al reiniciar el mismo clúster.
[PostgreSQL 18.7, registro y sincronización del commit preparado](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/access/transam/twophase.c#L2201-L2249)

El 16 de diciembre de 2026 UTC se observó la espera a los 2.061 ms en
AMD64 y a los 2.124 ms en ARM64 emulado. El cliente recibió confirmación en
ambas arquitecturas. El WAL se sincronizó hasta `0/17F45B0` y
`0/17F45B8`, respectivamente.
El ensayo usa un solo host y una demora inducida. Una preparación expirada
se puede revertir antes de ordenar el commit. El timeout de sentencia
dejó terminar la confirmación durable después de iniciada. AP1189
conserva evidencia parcial y la barrera de negocio sigue cerrada.

## Restauración de transacciones preparadas

El ensayo `59af613948a2c7c168a8a460549dafc120a70773`, base `1e9bf20`,
tomó una copia anterior a dos transacciones ficticias. El WAL archivado
contuvo ambas preparaciones y los desenlaces posteriores del origen,
identificados por XID. Tras retirar el contenedor origen, un segundo
PostgreSQL 18.7 verificó la copia y la cadena desde un volumen de solo
lectura y se detuvo en `0/3006EB0`, entre la preparación y el desenlace.
[PostgreSQL 18, transacciones de dos fases](https://www.postgresql.org/docs/18/two-phase.html)

El destino promovió la línea temporal 2. Las dos transacciones aparecieron
en `pg_prepared_xacts` tras restaurar y tras un nuevo reinicio. Las filas
ficticias, los comprobantes y la cola siguieron invisibles hasta resolver
cada transacción. La prueba confirmó una y revirtió la otra por comandos
de laboratorio. Constató una fila, un comprobante y una entrada de outbox.
Los desenlaces del origen quedaron fuera del punto restaurado y seguían
disponibles en el archivo. El ensayo pasó el 16 de diciembre de 2026 UTC
en Docker AMD64 y ARM64 emulado, con el mismo LSN en ambos casos.

## Resolución firmada de los desenlaces del origen

El ensayo `a00389476c1ff047bd450efd118dd96ef3472b1f`, base `1e9bf20`,
usa un contenedor de laboratorio que valida la copia, el WAL de preparación y los dos
desenlaces posteriores del clúster origen. Firma cada decisión con Ed25519.
La firma vincula el ensayo, el sistema PostgreSQL, la línea temporal de origen,
el punto recuperado, la huella de la copia y el archivo WAL, el GID, el XID y
el desenlace. La clave privada se genera en un directorio temporal del
firmante. El controlador pasa directamente al destino la huella de la clave
pública y el destino monta los dos volúmenes en modo de solo lectura.
[OpenSSL 3.5, verificación de firmas Ed25519](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/)

Antes de resolver, el destino coteja ambas decisiones y los XID pendientes de
su propio clúster restaurado. Se rechazan el recibo alterado, un XID incorrecto
aun con firma válida, un recibo ausente y una decisión de otro ensayo. Con
las dos decisiones válidas, recupera el desenlace que ya consta en WAL. La
prueba no automatiza una decisión previa al commit ni establece su límite
de tiempo. Confirma un caso de reconciliación local con el guard cerrado.
El 16 de diciembre de 2026 UTC pasó en PostgreSQL 18.7 Docker AMD64
y ARM64 emulado, al restaurar `0/3006EB8`. Ambos ensayos terminaron con
una escritura, un comprobante y una entrada de outbox.

## Reconciliación archivada tras una interrupción

En `75e3669`, el destino volvió a validar las decisiones firmadas después
de reiniciar PostgreSQL. Para cada XID cotejó el GID, el propietario y la
base si seguía preparado. Para reconocer un commit ya aplicado, exigió
el estado confirmado de PostgreSQL, la fila ficticia, un comprobante del
mismo XID y su entrada de outbox.

El primer reinicio dejó el rollback resuelto y el commit pendiente. El
segundo recuperó el commit ya aplicado. El reproceso final preservó una
sola escritura, un comprobante y una entrada de outbox. En otro destino
desechable se confirmó adrede la transacción cuya decisión firmada
ordenaba revertir. La divergencia detuvo la reconciliación y la otra
transacción siguió preparada. En el comando siguiente, el modo
`archived` ejecuta ambos casos en destinos separados.

El 16 de diciembre de 2026 UTC pasaron el ensayo archivado, el rechazo
del desenlace contradictorio y la regresión del modo `pending` en
PostgreSQL 18.7 Docker AMD64 y ARM64 emulado, con PITR a `0/3006EB8`.
El primer intento en ARM64 devolvió `exec format error` antes de iniciar
la imagen. Tras reiniciar Docker Desktop, la imagen volvió a ejecutar
`uname -m` como `aarch64` y completó ambos ensayos. Se usaron datos
ficticios, un solo escritor en el destino y volúmenes del mismo host.
La cota hasta el commit durable sigue pendiente.

## Decisión local previa al commit del origen

El ensayo `4453a61`, base `1e9bf20`, detiene el origen con ambas
transacciones preparadas y el WAL archivado en `0/3006EB8`. El origen
no llega a emitir `COMMIT PREPARED` ni `ROLLBACK PREPARED`. El firmante
comprueba la vigencia de la autorización ficticia antes de firmar y
después de sincronizar los archivos de decisión. El controlador entrega al
destino la huella de la clave pública y el digest confirmado de la
publicación. El destino coteja la publicación, la generación, el plazo y
los XID restaurados antes de resolver las transacciones.

El 16 de diciembre de 2026 UTC, PostgreSQL 18.7 en Docker AMD64 y ARM64
emulado recuperó una escritura, un comprobante y una entrada de outbox,
y revirtió la segunda transacción. Se rechazaron la autorización vencida
al firmar, la generación incompatible, la falta de confirmación y los
casos de firma y alcance del ensayo archivado. El controlador de
laboratorio fija la generación y la vigencia en una sola máquina. Queda
por demostrar cómo se resolvería la carrera con una revocación real y
cómo se mantendría la garantía hasta el commit durable de PostgreSQL.

```powershell
$ErrorActionPreference='Stop'
$platform='linux/amd64' # Usar linux/arm64 para repetir el ensayo.
$mode='pending' # Usar archived para verificar los desenlaces del origen.
$pg='postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$probe=(Resolve-Path -LiteralPath 'infra/recovery/local/verify-prepared-recovery.sh').Path
$run=[guid]::NewGuid().ToString('N')
$vault="agenda-t032-prepared-$run"
$decisions="agenda-t032-decisions-$run"
$containerArgs=@('--rm','--pull','never','--platform',$platform,'--network','none','--label','agenda.ticket=T-032','--env',"RPO_PREPARE_RUN_ID=$run",'--env',"RPO_PREPARE_MODE=$mode",'--tmpfs','/work:rw,size=640m,mode=1777','--mount',"type=bind,source=$probe,target=/probe.sh,readonly",'--entrypoint','bash')
$start='set -o pipefail; tr -d "\r" </probe.sh | bash -s -- "$1"'
$sign='chown postgres:postgres /decisions; chmod 700 /decisions; exec gosu postgres bash -ec "$1" _ sign'
$created=@()
try {
  foreach ($volume in @($vault,$decisions)) {
    docker volume create --label "agenda.rpo.probe=$run" $volume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'No se creó el volumen desechable' }
    $created += $volume
  }
  docker run @containerArgs --mount "type=volume,source=$vault,target=/vault" $pg -ec 'chown postgres:postgres /vault; chmod 700 /vault; exec gosu postgres bash -ec "$1" _ source' _ $start
  if ($LASTEXITCODE -ne 0) { throw 'Falló el origen desechable' }
  $signMounts=@('--mount',"type=volume,source=$vault,target=/vault,readonly",'--mount',"type=volume,source=$decisions,target=/decisions")
  $grant=@()
  if ($mode -eq 'pending') {
    $expired=[DateTimeOffset]::UtcNow.AddSeconds(-2).ToUnixTimeMilliseconds()
    $expiredResult=docker run @containerArgs @signMounts --env RPO_PREPARE_GRANT_GENERATION=1 --env "RPO_PREPARE_GRANT_DEADLINE=$expired" $pg -ec $sign _ $start 2>&1
    if ($LASTEXITCODE -eq 0 -or ($expiredResult -join "\n") -notmatch 'RPO_PREPARE_GRANT_EXPIRED') { throw 'El control de caducidad no dio el resultado esperado' }
    'RPO_PREPARE_EXPIRED_SIGN refused=1'
    $deadline=[DateTimeOffset]::UtcNow.AddMinutes(3).ToUnixTimeMilliseconds()
    $grant=@('--env','RPO_PREPARE_GRANT_GENERATION=1','--env',"RPO_PREPARE_GRANT_DEADLINE=$deadline")
  }
  $signed = docker run @containerArgs @signMounts @grant $pg -ec $sign _ $start
  if ($LASTEXITCODE -ne 0) { throw 'Falló el firmante' }
  $keyLine=@($signed | Select-String '^RPO_PREPARE_TRUSTED_KEY ([a-f0-9]{64})$')
  if ($keyLine.Count -ne 1) { throw 'No se verificó la clave del firmante' }
  $key=$keyLine[0].Matches[0].Groups[1].Value
  if ($mode -eq 'pending') {
    $batchLine=@($signed | Select-String '^RPO_PREPARE_TRUSTED_PUBLICATION ([a-f0-9]{64})$')
    if ($batchLine.Count -ne 1) { throw 'No se verificó la publicación del firmante' }
    $grant+=@('--env',("RPO_PREPARE_TRUSTED_PUBLICATION="+$batchLine[0].Matches[0].Groups[1].Value))
  }
  docker run @containerArgs @grant --user postgres --env "RPO_PREPARE_TRUSTED_KEY=$key" --mount "type=volume,source=$vault,target=/vault,readonly" --mount "type=volume,source=$decisions,target=/decisions,readonly" $pg -ec $start _ restore
  if ($LASTEXITCODE -ne 0) { throw 'Falló el destino desechable' }
  if ($mode -eq 'archived') {
    docker run @containerArgs --user postgres --env "RPO_PREPARE_TRUSTED_KEY=$key" --mount "type=volume,source=$vault,target=/vault,readonly" --mount "type=volume,source=$decisions,target=/decisions,readonly" $pg -ec $start _ restore-conflict
    if ($LASTEXITCODE -ne 0) { throw 'Falló la prueba de desenlace contradictorio' }
  }
} finally {
  foreach ($volume in $created) {
    $owner=docker volume inspect --format '{{index .Labels "agenda.rpo.probe"}}' $volume
    if ($LASTEXITCODE -ne 0 -or $owner -ne $run) { throw 'No se confirmó la propiedad del volumen' }
    docker volume rm $volume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'No se retiró el volumen desechable' }
  }
}
```

## Cita confirmada después de la copia base

El ensayo `e7318c2` crea y confirma una cita ficticia después de tomar
la copia base, con el esquema real de PostgreSQL y sus 75 migraciones.
La transacción incluye la cita, la solicitud de creación, la auditoría,
la revisión y dos asignaciones. El controlador comprueba que el WAL
archivado ya contiene el commit del XID confirmado antes del punto
restaurado. En el destino exige el mismo XID y el mismo contenido de
creación tras aplicar los registros firmados de revocación, borrado y
avisos.

La prueba HTTP del destino devuelve 200 para la cita recuperada al
asistente con vínculo vigente, 404 al asistente desvinculado y 401 a
la sesión revocada. La cita dada de baja también queda oculta. La
reconciliación repite cada baja, revocación y cambio de aviso sin
duplicar sus efectos.

En PostgreSQL 18.7 Docker el ensayo pasó con AMD64 al LSN `0/401DF80`
y ARM64 emulado al LSN `0/401DFC0`. En ambas ejecuciones se confirmó y
recuperó el XID `1073`. La variante básica sin rutas también pasó en
AMD64. Para repetir la campaña con rutas se usa el mismo comando
`verify-stale-authority.mjs` y la imagen fija del verificador descrita
en este runbook.

La escritura de origen se ejecuta con SQL en el clúster desechable y la
lectura se hace con las rutas del backend. Quedan pendientes la
confirmación del CRUD bajo el guard ordinario y la cota hasta el commit
durable exigida por el ADR. El ensayo usa volúmenes del mismo host.

## Confirmación con WAL y decisión en custodia

El criterio autorizado mantiene el RPO de una hora y exige verificar
la escritura y su decisión en custodia independiente antes de responder
éxito. Los commits `b3be31e` y `bcfbe31` prueban el protocolo en
contenedores de laboratorio. El origen termina después de preparar.
El firmante verifica la copia y el WAL archivado y publica decisiones
vinculadas al GID y XID. Un custodio con clave distinta vuelve a leer el
archivo y las decisiones en volúmenes de solo lectura, firma la
confirmación y relee su propio comprobante después de sincronizarlo.

Las pruebas exigen el mismo XID, GID, línea temporal, huella WAL,
generación y plazo. La ruta aislada devuelve 503 sin el comprobante,
con un documento alterado, con generación incompatible o con evidencia
vencida. Devuelve 201 tras verificar ambas firmas y comprobar que el
destino recuperó la escritura, el comprobante y una entrada de outbox.
Otro destino recupera esa misma decisión emitida en plazo con un reloj
de ensayo situado después del vencimiento. La ruta sigue devolviendo
503 para una confirmación nueva a esa hora.

Se ejecuta con la imagen PostgreSQL 18.7 indicada por el verificador.

```powershell
node infra/recovery/local/verify-write-confirmation.mjs linux/amd64
node infra/recovery/local/verify-write-confirmation.mjs linux/arm64
pnpm exec vitest run apps/backend/tests/rpo-write-confirmation.test.ts
```

Los tres roles del ensayo comparten host y usan claves efímeras. Quedan
pendientes conectar el coordinador al CRUD real de T-009, acreditar la
serialización entre publicación y revocación concurrentes y validar el
cierre de preparaciones tras fallos. En producción G11 conserva la
custodia independiente y su ensayo operativo.
[Preparación de transacciones en PostgreSQL](https://www.postgresql.org/docs/18/sql-prepare-transaction.html)

## Preparación con el adaptador de Prisma

El ensayo usa Prisma con un adaptador PostgreSQL local. Una transacción
de Prisma inserta una fila ficticia y se prepara. Otra conexión
comprueba que la fila permanece invisible hasta `COMMIT PREPARED`.
Al interrumpir una segunda transacción con un error, el adaptador
revierte el cambio y deja cero preparaciones pendientes. El resultado
verifica la frontera del adaptador para la integración posterior del
coordinador en las rutas reales.

```powershell
& ./infra/recovery/local/verify-prisma-preparation.ps1 -VerifierImage sha256:58a96f4fcb2c2b7ce468db63f6311c1088d743ba7f50c398d48ee44a4743bfb4
```

## Confirmación HTTP y recuperación de agenda

El ensayo `a1a8567` usa las rutas HTTP de agenda, los servicios y el guard reales con datos ficticios. El host de laboratorio inyecta Prisma con el coordinador solo para las mutaciones. El servidor ordinario sigue cerrado. No hay interruptor de aplicación, cambio de contrato HTTP ni despliegue. Se conservan RPO de una hora y G11 operativo en I01/I02.

En la raíz del repositorio, con Node 24.22.3, pnpm 11.25.0 y la imagen PostgreSQL 18.7 fijada por digest disponible en Docker, ejecutar las cuatro combinaciones.

```powershell
foreach ($platform in 'linux/amd64','linux/arm64') {
  foreach ($order in 'before','after') {
    pnpm --filter @agenda-virtual/backend exec tsx ../../infra/recovery/local/verify-agenda-recovery.mts $platform $order
    if ($LASTEXITCODE -ne 0) { throw 'Falló el ensayo de recuperación' }
  }
}
```

El proceso monta las 75 migraciones y abre PostgreSQL solo en loopback con credencial aleatoria. El custodio aislado sin red copia la base y los segmentos desde un volumen de entrada de solo lectura a su propio volumen. Comprueba el manifiesto, los hashes, la continuidad y el PREPARE del XID y GID concretos antes de aceptar la decisión firmada. Serializa decisión y revocación con un bloqueo de archivo y conserva el índice firmado. El origen carece de acceso al volumen de custodia. Solo se exportan base, cadena y WAL al destino. Docker y el anfitrión siguen siendo un dominio de fallo común. La prueba no certifica aislamiento entre máquinas ni claves operativas.

Las diez entradas de A05 que usan `runAgendaMutation` comparten el guard. En el laboratorio el coordinador toma primero la fila de autoridad, comprueba el cursor, la atestación, el sistema, la línea temporal, la generación y el reloj. El guard comprueba la identidad de la transacción antes de preparar. Una transacción ordinaria continúa denegada incluso con el cursor instalado. La actividad de sesión previa a una denegación se revierte desde `1e9bf20`. Los otros consumidores del inventario conservan la denegación hasta su propia integración.

| PostgreSQL | Orden de la revocación | Edad de la última decisión al incidente (ms) | Hasta comprobación de lectura segura (ms) | Confirmadas perdidas |
| --- | --- | ---: | ---: | ---: |
| AMD64 | antes | 2132 | 4825 | 0 |
| AMD64 | después | 603 | 4111 | 0 |
| ARM64 emulado | antes | 17025 | 22496 | 0 |
| ARM64 emulado | después | 4790 | 21505 | 0 |

- AP1189 y AP1191, PASS para el CRUD ensayado. Una firma alterada provoca 503 con la preparación aún invisible. La lectura auténtica permite resolverla y repetir la solicitud sin duplicar. En ambos órdenes se observó contención real en custodia y un revocador SQL bloqueado por la preparación. Si gana la revocación, el segundo escritor no entra y se exige prueba firmada de descarte antes de revertir. Si gana la decisión, se conserva su resolución. Tras revocar, la generación cambia y otra escritura recibe 503.
- AP543 y AP1098, PASS local. Se retira el contenedor de origen. Se revalida el índice, las firmas y la cadena. El destino recupera la versión 3 eliminada con la restauración todavía preparada. Solo tras reconciliar el GID y XID aparece la versión 4 privada. Se verifican cuatro revisiones, cuatro auditorías, una solicitud de alta y tres comprobantes de mutación. La asignación sigue retirada, el acuse permanece en la revisión 2 y el aviso y su outbox permanecen cancelados. La lectura HTTP coincide con el origen. Una escritura sin autoridad devuelve 503.
- AP1185–1188 y G11 operativo quedan pendientes. Se mide la edad de la última decisión, la pérdida observada y el tiempo automatizado de recuperación. Este laboratorio conserva el controlador y sus anclas y simula la pérdida del primario. Faltan operación externa, escala, detección humana, autorizaciones y reapertura productiva. No se ejecutó purga ni se usaron datos reales.

La campaña de `625907a` requiere además PostgreSQL desechable migrado en 127.0.0.1, base `agenda_test`, credencial efímera en `DATABASE_URL` y `AGENDA_ALLOW_SYNTHETIC_DB=1`. Ejecutar `pnpm exec vitest run --config infra/recovery/local/vitest.rpo.config.mjs --coverage`. Pasaron 65 casos en seis archivos. Cobertura V8 de ambas fuentes de T-032 en una misma ejecución, 96.25 % de sentencias, 96 % de ramas, 100 % de funciones y 98.62 % de líneas. Cada archivo supera 93 % por indicador. La agregación global queda para I02.

Fuente de la secuencia de commit:
[PostgreSQL 18.7, `CommitTransaction`](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/access/transam/xact.c#L2199-L2222).
