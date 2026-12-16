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
El commit autorizado de una cita, la reconciliación y G11 operativo
siguen pendientes de ejecución.

## Cierre pendiente

PostgreSQL 18.7 suspende las interrupciones y desactiva
`transaction_timeout` antes de la fase de commit durable. Medir el tiempo
hasta un trigger diferido o acotar un bloqueo anterior cubre solo la fase
previa a ese tramo. El ADR exige demostrar una cota hasta el commit.
El guard ordinario se mantiene cerrado mientras se resuelve esa
condición. El cierre también exige revisar el orden de bloqueos en los
consumidores y probar recuperación con reconciliación. La firma del
fixture acredita únicamente la verificación local del formato.

Fuente de la secuencia de commit:
[PostgreSQL 18.7, `CommitTransaction`](https://github.com/postgres/postgres/blob/REL_18_7/src/backend/access/transam/xact.c#L2199-L2222).
