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
