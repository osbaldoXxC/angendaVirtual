# I01.04 · Restauración PostgreSQL con custodia local separada

El ensayo usa PostgreSQL 18.7, datos ficticios y Docker sin red ni puertos publicados. El origen reside en un contenedor con almacenamiento temporal. El repositorio de la copia y el WAL vive en un volumen distinto y conserva la evidencia cuando se detiene el origen. El verificador ejecuta con otro UID y monta ese volumen en modo de solo lectura. La instancia que restaura tiene su propio almacenamiento temporal. Todos los componentes comparten el host de laboratorio.

## Contrato de evidencia para T-032

| Dato | Evidencia que entrega I01.04 |
| --- | --- |
| Entorno | `t029-custody` en Docker local con datos ficticios. Registrar plataforma, digest de imagen y SHA del código del ensayo. |
| Origen | Identificador de sistema de PostgreSQL, línea temporal en el nombre del segmento y punto de restauración del ejercicio. |
| Copia y cadena | El volumen contiene la copia y su `backup_manifest`, más un directorio WAL. `pg_verifybackup` valida la copia. El verificador lee el WAL del destino, compara los hashes SHA-256 del manifiesto y segmento objetivo y comprueba el punto con `pg_waldump`. El replay verifica que la cadena requerida permite alcanzar el punto. |
| Posición y tiempo | LSN del punto solicitado, nombre de su segmento y hora UTC de la última fila confirmada antes del marcador. El log de replay acredita que la recuperación alcanzó el marcador y la consulta confirma el conjunto recuperado. |
| Fallo y separación | Un arranque sin el segmento objetivo debe fallar antes de admitir consultas. El verificador comprueba que el volumen de evidencia es de solo lectura. |

El comprobante se genera para el ensayo junto a los archivos que verifica. T-032 conserva la responsabilidad por identidad de despliegue y época externa, autenticación de atestaciones, permisos por rol, reloj y vigencia, revocación, y autoridad de escritura dentro de la transacción. El ejercicio acredita custodia y lectura separadas del origen dentro de un host. G11 operativo requiere custodia independiente, cobertura de retención, reconciliación y ensayos propios.

## Repetición local

Ejecutar desde la raíz con Docker Desktop en modo Linux y la imagen PostgreSQL fijada ya disponible en la caché.

```powershell
$probe = './infra/terraform/agenda/scripts/recovery-local/verify.ps1'
& $probe -Platform linux/amd64
& $probe -Platform linux/arm64
```

Cada ejecución debe informar `CUSTODY_REPLAY_PASS` y `rows=f|{1,2}`. La fila 3 se escribe después del punto y debe quedar fuera del destino. El fallo deliberado debe aparecer antes del replay exitoso. El script retira el volumen y los contenedores ficticios del ensayo al terminar.

## Resultado del ensayo

El 16 de diciembre de 2026 UTC se ejecutaron los dos comandos sobre
`66eb9f2fd284db9665f7c7b3b3b9f0192414ffed` (base `7f29fe3`), Docker Engine
28.5.1 en Windows con servidor Linux AMD64 y PostgreSQL 18.7. ARM64 se
ejecutó con emulación.

| Prueba | AMD64 | ARM64 emulado |
| --- | --- | --- |
| AP539 · Verificación de copia y lectura de WAL | PASS local | PASS local |
| AP540 · Fallo y ausencia de acceso con WAL faltante | PASS local | PASS local |
| AP543 · Replay al punto y filas `{1,2}` | PASS local | PASS local |
| G11 · Custodia externa y recuperación operativa | NO EJECUTADO | NO EJECUTADO |

Ambas ejecuciones identificaron el segmento `000000010000000000000004` y
el LSN `0/4004EE0` de sus fixtures independientes. El origen se apagó antes
de leer el repositorio desde el verificador. Tras reproducir el punto, se
eliminaron los recursos desechables del ensayo.

El acceso de PostgreSQL en el laboratorio usa el socket dentro de cada
contenedor y datos ficticios. El ensayo deshabilita TCP y Docker no
publica puertos ni habilita red. Este esquema no concede credenciales
ni habilita tráfico o escrituras de aplicaciones.

## Huella de almacenamiento del ensayo

El 16 de diciembre de 2026 UTC se ejecutó `5f1e241` sobre la base
`1e9bf20`. PostgreSQL 18.7 corrió en Docker Engine 28.5.1, con un límite
por contenedor de dos CPU y 2 GiB de RAM, disco temporal y red
deshabilitada. ARM64 se ejecutó con emulación. La fixture actualizó una
revisión y guardó auditoría y outbox en cada transacción. Verificó 1 001
revisiones, 1 001 filas de auditoría y 1 001 filas de outbox. El segundo
lote usó diez clientes y dos hilos de `pgbench` con cien transacciones por
cliente. El cliente recibió un ID separado para elegir su fila.
[Variables de pgbench](https://www.postgresql.org/docs/18/pgbench.html#PGBENCH-AUTOMATIC-VARIABLES)

| Resultado en bytes | AMD64 | ARM64 emulado |
| --- | ---: | ---: |
| WAL generado, una transacción | 35 784 | 35 784 |
| Segmento archivado, una transacción | 16 777 216 | 16 777 216 |
| Segmento tras `gzip -n -6`, una transacción | 22 075 | 22 076 |
| WAL generado, mil transacciones | 429 400 | 469 864 |
| Segmento archivado, mil transacciones | 16 777 216 | 16 777 216 |
| Segmento tras `gzip -n -6`, mil transacciones | 161 368 | 162 449 |
| Copia base verificada, TAR | 41 758 720 | 41 789 440 |
| Copia base verificada, TAR con `gzip -n -6` | 3 227 946 | 3 230 847 |

El ensayo fuerza el cambio de segmento tras cada lote y comprueba que
el archivador marcó el segmento como terminado. El almacenamiento es
desechable. Los tamaños corresponden a datos ficticios y pueden
variar entre ejecuciones. `gzip` mide el efecto de la compresión sobre
estos archivos. La cadencia, el formato de custodia y su herramienta
operativa siguen pendientes. Esta medición contribuye a AP1173 y
AP1175. La carga de API, la capacidad ARM nativa y G10–G12 requieren
sus propias pruebas.

```powershell
$probe=(Resolve-Path -LiteralPath 'infra/terraform/agenda/scripts/recovery-local/measure-wal-footprint.sh').Path
$image='postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
foreach ($platform in @('linux/amd64','linux/arm64')) {
    docker run --rm --pull never --platform $platform --network none --cpus 2 --memory 2g --label 'agenda.ticket=T-029' --user postgres --tmpfs '/work:rw,size=512m,mode=1777' --mount "type=bind,source=$probe,target=/probe.sh,readonly" --entrypoint bash $image -ec 'set -o pipefail; tr -d "\r" </probe.sh | bash'
    if ($LASTEXITCODE -ne 0) { throw "Falló la medición en $platform" }
}
```

## Pérdida del origen y tiempo hasta la lectura verificada

El modo `-MeasureIncident` comprueba que el origen ficticio confirmó las
filas 1, 2 y 3. Las primeras dos quedan antes del punto archivado y la
tercera después. El origen usa almacenamiento temporal. El controlador
confirma la identidad de su contenedor y termina ese proceso con
`SIGKILL`. El destino en otro contenedor verifica la copia y el WAL en modo
de solo lectura, restaura al punto elegido y acredita las filas 1 y 2
mediante SQL. [Terminación del contenedor](https://docs.docker.com/reference/cli/docker/container/kill/) ·
[Comportamiento de tmpfs al detener un contenedor](https://docs.docker.com/engine/storage/tmpfs/)

Se registran tres medidas distintas.

- `excluded` cuenta las filas confirmadas que quedaron fuera del punto
  restaurado. El conjunto esperado se verifica antes y después del fallo.
- `commit_gap_ms` mide el intervalo entre los commits de las filas 2 y 3.
  El origen lo consulta con `pg_xact_commit_timestamp`. El intervalo
  corresponde a esos dos cambios y se registra por separado de la edad
  del punto recuperable en el momento del incidente.
  [Marca de commit de PostgreSQL](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-COMMIT-TIMESTAMP)
- `to_verified_read_ms` mide con un reloj monotónico del controlador
  desde que se solicita la interrupción hasta que llega el resultado
  validado. Incluye arranque, validación, copia, replay y el chequeo SQL.

El 16 de diciembre de 2026 UTC, el cambio `e7e69a0` sobre `1e9bf20`
pasó en PostgreSQL 18.7 y Docker Engine 28.5.1 en Windows. AMD64 y ARM64
emulado usaron el mismo host. Las cifras corresponden a una observación
por plataforma y al punto de cada ensayo.

| Plataforma | LSN recuperado | Filas confirmadas / recuperadas / excluidas | Intervalo entre commits (ms) | Hasta lectura verificada (ms) |
| --- | --- | --- | ---: | ---: |
| AMD64 | `0/4004EE0` | 3 / 2 / 1 | 167 | 5 856 |
| ARM64 emulado | `0/5004EE0` | 3 / 2 / 1 | 13 361 | 15 508 |

La prueba aporta evidencia parcial a AP1178, AP1185 y AP1188. G11
operativo exige medir detección, escalamiento, aprovisionamiento seguro,
custodia independiente, reconciliación de permisos y borrados, y lectura
autorizada de la agenda manual. Los objetivos de una hora de RPO y ocho
horas de RTO siguen sujetos a ese ensayo.

```powershell
$probe = './infra/terraform/agenda/scripts/recovery-local/verify.ps1'
& $probe -Platform linux/amd64 -MeasureIncident
& $probe -Platform linux/arm64 -MeasureIncident
```

## Validación del clúster y posición reproducida

En `e5bb5f4`, el comprobante temporal incluye el segmento, la posición
LSN del marcador, los SHA-256 del manifiesto y el segmento y el identificador
de sistema del clúster. Se exige un registro con esos cinco campos y se
valida su forma antes de usar el segmento como ruta. El ensayo genera su
propio volumen nuevo en cada ejecución.

La consulta que verifica las filas también obtiene el identificador de
sistema y [la última posición WAL reproducida por PostgreSQL](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-RECOVERY-INFO-TABLE).
Ambas deben coincidir con el comprobante del origen antes de emitir
`CUSTODY_INCIDENT_VERIFIED` o `CUSTODY_REPLAY_PASS`. Con la misma lectura,
el comparador debe rechazar un LSN un byte anterior y un identificador
de clúster distinto. El mensaje `CUSTODY_TARGET_VERIFIED` confirma estos
controles y muestra la posición leída en el destino. La comprobación
detecta discrepancias, pero el comprobante y la copia comparten volumen
y no autentican a un custodio independiente.

El 17 de diciembre de 2026 en Windows con Docker Engine 28.5.1 y
PostgreSQL 18.7 pasaron los cuatro comandos de este runbook, con y sin
`-MeasureIncident` en ambas plataformas. Sin WAL, la recuperación rechazó
el arranque antes de alcanzar el marcador. Con la cadena completa se
verificaron origen, LSN `0/4004EE0` y filas `{1,2}` en los cuatro casos.

| Incidente simulado | Confirmadas / recuperadas / posteriores al marcador | Entre commits (ms) | Hasta lectura verificada (ms) |
| --- | --- | ---: | ---: |
| AMD64 | 3 / 2 / 1 | 92 | 2 329 |
| ARM64 emulado | 3 / 2 / 1 | 5 052 | 4 998 |

La fila 3 se confirmó después del marcador por diseño. El ensayo mide
una restauración a un punto determinado y no la garantía de éxito del
protocolo de T-032. Una observación por plataforma, sin comparación de
rendimiento ni certificación de RPO o RTO. AP539, AP540, AP543, AP1178,
AP1185 y AP1188 conservan evidencia local parcial. G11 sigue pendiente.

## Caída de PostgreSQL con réplica síncrona

El caso de `4b0b6df` ensaya **dos procesos PostgreSQL 18.7**, con
directorios separados y sockets Unix dentro de un contenedor sin red.
Los directorios están en memoria temporal. El servidor de réplica nace de
una copia física verificada. No se usan datos, procesos o discos de AWS.

```powershell
$probe = (Resolve-Path './infra/terraform/agenda/scripts/recovery-local/verify-synchronous-standby.sh').Path
$image = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
foreach ($platform in 'linux/amd64','linux/arm64') {
    docker run --rm --pull never --platform $platform --network none --cpus 2 --memory 2g --label agenda.ticket=T-029 --user postgres --tmpfs '/work:rw,size=768m,mode=1777' --mount "type=bind,source=$probe,target=/probe.sh,readonly" --entrypoint bash $image -ec 'set -o pipefail; tr -d "\r" </probe.sh | timeout 300 bash'
    if ($LASTEXITCODE -ne 0) { throw "Falló el ensayo en $platform" }
}
```

1. Verificar el identificador del clúster, estado de réplica `streaming|sync`
   y [confirmación remota aplicada](https://www.postgresql.org/docs/18/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT).
   Pausar el replay y escribir en una transacción una revisión, una eliminación y una revocación ficticias.
2. Exigir que el escritor espere en `SyncRep` y que la réplica conserve la
   versión anterior. Reanudar el replay, verificar el fin correcto del cliente
   y leer los cambios en la réplica. Registrar la posición aplicada.
3. Rechazar promoción con el primario activo. Interrumpir explícitamente
   el proceso del laboratorio, verificar que se detuvo, rechazar identidad
   incorrecta y posición aún no alcanzada. Promover únicamente el destino
   correcto que ya cubre el punto registrado.
4. Comprobar revisión 2, ausencia de la fila eliminada y revocación vigente.
   Exigir fallo de escritura en la nueva conexión por el modo de solo
   lectura predeterminado. En producción dicho valor predeterminado
   puede cambiarse y es insuficiente para controlar el acceso. Mantener
   la protección independiente y el bloqueo de escrituras de T-032.

PASS el 17 de diciembre de 2026 en Docker 28.5.1. Desde la solicitud
de parada inmediata hasta las comprobaciones posteriores a la promoción,
el reloj de pared del contenedor midió 259 ms en AMD64 y 2 073 ms en
ARM64 emulado. Una observación por plataforma. En ambas se verificó la
posición `0/3036A88`. Estas cifras excluyen detección real del incidente,
aprovisionamiento, red, cambio de endpoint, reconexión y reanudación
segura de la agenda. No estiman el RTO de AWS.

### Respuesta propuesta por tipo de fallo

- **Proceso caído con disco sano.** Impedir escrituras hasta comprobar
  recuperación, consistencia y vigencia de las decisiones de seguridad.
  Un supervisor puede reiniciar el proceso. Un fallo de PostgreSQL por
  sí solo no justifica cambiar de zona.
- **Host o zona inaccesible.** Un segundo disco local comparte el fallo.
  Con [EBS Multi-AZ](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-multi-az-volumes.html)
  la réplica de datos existe sin otra instancia activa, pero el volumen
  no conmuta automáticamente. Confirmar que el primario anterior quedó
  aislado, la réplica es válida y está sincronizada antes de solicitar la
  conmutación autorizada. Comprobar zona activa, conectar el volumen al
  host de recuperación, montar, arrancar, reconciliar y redirigir la API.
  La llamada de conmutación altera el volumen. No utilizarla para sondeo.
  Si la réplica está desfasada, bloquear la confirmación de nuevas escrituras
  sin custodia verificable. Conservar copias base y WAL independientes.
- **Dos servidores PostgreSQL.** La espera síncrona puede detener
  confirmaciones si desaparece la réplica. Para automatizar la promoción
  se necesitan detección independiente y [aislamiento verificable del
  primario anterior](https://www.postgresql.org/docs/18/warm-standby-failover.html).
  Una falta de respuesta de red no demuestra que el primario esté apagado.
  Reconstruir la reserva antes de recuperar la protección normal.
- **RDS Multi-AZ.** AWS [conmuta el endpoint de la base](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.Failover.html).
  El cliente debe reconectar y resolver operaciones inciertas por su
  identidad antes de reintentar. Aún hace falta proteger el servidor de API.
- **Borrado accidental, corrupción o compromiso.** La réplica puede
  reproducir el daño. Restaurar a un punto seguro desde copias y WAL
  aislados, reconciliar permisos, borrados, auditoría y decisiones de T-032
  antes de reabrir. No promover a ciegas.

El ensayo no implementa un detector de caídas, un mecanismo distribuido de
exclusión ni un servicio de alta disponibilidad. AP545, AP546 y AP1178
tienen solo evidencia de laboratorio con tablas sintéticas. G11 continúa
abierto.

## T-029 · Dos réplicas HTTP sintéticas en Compose

`dadba14` · PASS local, Linux AMD64, Engine 28.5.1 y Compose 2.40.0.
Ejecutar desde la raíz con Docker y la imagen Node fijada por digest ya
presente. El [ensayo](../../../infra/terraform/agenda/scripts/replicas-local/verify.ps1)
usa un proyecto aleatorio y red interna. No publica puertos, descarga imágenes
ni monta el socket de Docker. El script retira su proyecto al terminar.

```powershell
& ./infra/terraform/agenda/scripts/replicas-local/verify.ps1
```

| Fase | A (200) | B (200) | HTTP 503 | Reinicios de A |
| --- | ---: | ---: | ---: | ---: |
| Ambas listas | 10 | 10 | 0 | 0 |
| A viva pero fuera de servicio | 0 | 20 | 0 | 0 |
| Ninguna lista | 0 | 0 | 20 | 0 |
| B vuelve y A se recupera tras salir con código 17 | 10 | 10 | 0 | 1 |

El distribuidor de prueba consulta la disponibilidad antes de cada GET
y evita repetir peticiones. La prueba compara estados estables y recuentos,
sin medir latencia ni solicitudes en vuelo durante la transición.
Solo se prueba la política de [reinicio de Docker](https://docs.docker.com/engine/containers/start-containers-automatically/)
ante salida del proceso. Un contenedor enfermo siguió ejecutándose.
Faltan supervisión de bloqueos, carga real, API autenticada, ARM nativo,
caída de host y conmutación de EBS. G10–G12 siguen abiertos.

Se aplicó la guía [docker-compose-patterns de Docker](https://github.com/docker/skills/blob/8dda0341f9789928a2bc94d76b5fa822500ad830/skills/docker-compose-patterns/SKILL.md)
en lectura, sin instalación. Revisión fijada por el enlace, licencia Apache-2.0,
SHA-256 de la guía `01daf238e386084ecbfbcef4bbc1c17f5a09a24f4a17063f6e3d0b3593a2f489`.
Se validó la configuración con `docker compose config --quiet`.

## T-029 · Recuperación desde objetos comprimidos

`f8d8cdb` · 17 de diciembre de 2026 · AP526, AP539 y AP540 parciales.
El ensayo usa la imagen fijada de PostgreSQL 18.7 en Docker Linux AMD64
y ARM64 emulado. Requiere soporte para montar un subdirectorio de volumen
(`volume-subpath`). Desde la raíz, con las imágenes ya disponibles, ejecutar

```powershell
$probe = './infra/terraform/agenda/scripts/recovery-local/verify.ps1'
foreach ($platform in 'linux/amd64','linux/arm64') {
  & $probe -Platform $platform -Compressed
  & $probe -Platform $platform -Compressed -MeasureIncident
}
```

El origen empaqueta la copia base y comprime por separado cada segmento
terminado de la línea temporal del ensayo hasta el marcador. El consumidor
monta únicamente el subdirectorio de comprimidos y su comprobante en modo
de solo lectura. Exige que la base y los WAL originales sean inaccesibles.
Comprueba que gzip rechaza una copia y un segmento objetivo truncados en
un byte, descomprime los originales íntegros en almacenamiento temporal y
verifica hashes, manifiesto, marcador, posición y clúster. En modo normal
exige además el fallo de recuperación sin el WAL objetivo.

| Plataforma | Apagado normal | Interrupción del origen | Hasta lectura comprobada tras interrupción |
| --- | --- | --- | ---: |
| Linux AMD64 | PASS | PASS | 3 754 ms |
| Linux ARM64 emulado | PASS | PASS | 7 096 ms |

Los cuatro ensayos recuperaron las filas 1 y 2 en `0/4004EE0`. La fila 3,
posterior al marcador, queda deliberadamente fuera de esa restauración.
La medición comienza después de comprimir y termina al comprobar la lectura.
Excluye transferencia, aprovisionamiento, redirección de tráfico y
reconciliación operativa. El comprobante comparte el laboratorio con los
objetos. Este ejercicio no certifica la independencia de la custodia, la
retención efectiva de 30 días, el control de confirmaciones de T-032, el
cifrado en S3 ni los objetivos productivos de G11.
