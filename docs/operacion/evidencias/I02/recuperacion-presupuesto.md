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
