# I02 · Recuperación aislada y presupuesto Terraform

Ensayos en `e3ae94bcb54e572ac16ca5fee1809efc750d6525` con contenedores desechables y datos ficticios. Se conserva el alcance de [I01.04](../../runbooks/recuperacion-local.md).

## G11 · Incidente y restauración sintéticos

`./infra/terraform/agenda/scripts/recovery-local/verify.ps1 -Platform linux/amd64 -MeasureIncident` devolvió `CUSTODY_REPLAY_PASS` y `CUSTODY_INCIDENT_PASS`. PostgreSQL 18.7, imagen fijada por el repositorio, sin red de Docker ni puertos publicados. El origen confirmó tres filas. Tras interrumpirlo, el verificador leyó copia y WAL en un volumen de solo lectura, validó el destino `0/4004EE0` y recuperó las filas `{1,2}`. Las comprobaciones rechazaron un punto un byte anterior y otro identificador de clúster.

- Transcurrieron 154 ms entre el último commit recuperado y el commit excluido. Esta medida corresponde al intervalo entre commits de la fixture.
- Desde la interrupción hasta la lectura verificada transcurrieron 5.042 ms. El ensayo completo tardó menos de 10 s, incluida la preparación y la limpieza.
- ARM64 quedó pendiente en esta ronda. Se obtuvo la imagen fijada para `linux/arm64`; Docker devolvió `exec format error` al iniciar `bash`. La evidencia ARM64 histórica está vinculada en el runbook y la repetición de este candidato sigue pendiente.

G11 aporta evidencia local para AP539, AP543, AP1178, AP1185 y AP1188. La pérdida de zona o de host, la reconciliación de accesos y borrados y la recuperación operativa real quedan como deuda I02/I03.

## G12 · Modelo de presupuesto

Terraform 1.9.5 en Windows AMD64. Sobre `infra/terraform/agenda/continuity` pasaron `fmt -check`, `init -backend=false -input=false`, `validate` y `test -no-color` (17/17). El `plan -input=false -lock=false -no-color` local devolvió `assessment = "incomplete"`, `base_usd = 14.8992`, `remaining_usd = 3.1008` y `total_usd = null`. El margen se calcula antes de copias y WAL, CDN, almacenamiento web, transferencia, CPU/E/S extra, monitoreo, pruebas, recuperación, otros recursos e impuestos. Las tarifas del catálogo versionado se usaron como insumo del modelo local.

G12 sigue parcial. La evidencia cubre aritmética y validación de límites AP549/AP1173/AP1175, con facturación y pruebas reales como deuda. [Fuentes y partidas del presupuesto](../../PRESUPUESTO-Y-GATES.md).

## PostgreSQL ARM64 con recuperación hasta un punto marcado

Sobre el árbol de `8e42558`, se repitió el incidente con PostgreSQL 18.7 aarch64 emulado en origen y destino. La imagen fijada del laboratorio es `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`. QEMU user-mode invocó explícitamente los binarios ARM64 sin instalar intérpretes en el host. Una instancia desechable AMD64 inicializó el directorio; el origen ARM64 generó la copia y el WAL y el destino ARM64 hizo el replay. Los tres volúmenes llevaban etiqueta exclusiva y ningún contenedor publicó puertos ni tuvo red.

El verificador comprobó la copia con `pg_verifybackup --no-parse-wal` y el segmento con `pg_waldump`. La posición marcada fue `0/3004BA8`, segmento `000000010000000000000003`. El origen confirmó `{1,2,3}` antes de interrumpirlo con SIGKILL. El destino leyó el repositorio de custodia como solo lectura, copió la base y el WAL a almacenamiento propio, verificó el marcador en el log de replay y confirmó `{1,2}` después de salir de recuperación.

| Resultado de laboratorio | Medida |
| --- | ---: |
| Filas confirmadas / recuperadas / excluidas | 3 / 2 / 1 |
| Intervalo entre commits recuperado y excluido | 774 ms |
| Cota superior de la antigüedad del punto recuperable al interrumpir | 2.436 ms |
| Desde solicitar la interrupción hasta lectura verificada | 2.223 ms |

La cota RPO de laboratorio suma la edad medida por PostgreSQL y la duración del controlador hasta confirmar la interrupción. El RTO observado incluye la preparación del destino y su lectura. La primera variante con `recovery.signal` se detuvo porque PostgreSQL exige `restore_command`. La ejecución que pasó usa `standby.signal` y los segmentos verificados ya copiados en `pg_wal`, con promoción solo en el marcador.

Repetición local con el binario QEMU auditado y las variantes AMD64 y ARM64 de la imagen fijada ya en caché:

```powershell
& ./docs/operacion/evidencias/I02/recuperacion-arm64.ps1 -QemuPath <ruta-del-binario-linux-amd64>
```

SHA-256 del ejecutor en el ensayo `c552d6a4798832f217c2beae83d54c6e42adf8a49f0a15afca60c9789926f08c`. El resultado acredita el ensayo sintético de G11 en ARM64 para AP539, AP543, AP1178, AP1185 y AP1188. La pérdida real de host o zona, custodia externa, restitución de permisos y reconciliación productiva siguen en I02/I03.
