# I02.05 · Preparación de carga sintética local

Estado: **PASS del arnés sintético**, Windows AMD64, k6 2.4.0. La Máquina A
utilizó un binario temporal cuya descarga y SHA-256 fueron verificados por el
orquestador. Esta prueba no demuestra capacidad de la aplicación ni de ARM64.

El protocolo `infra/quality/k6/i02-loopback.js` admite únicamente una URL
`http://127.0.0.1:<puerto>`, no sigue redirecciones y exige la identidad
exacta `agenda-i02-synthetic-v1` antes de lanzar el escenario. El fixture
`synthetic_fixture.py` escucha exclusivamente en IPv4 loopback, responde
datos estáticos ficticios y no importa aplicación, base de datos ni credenciales.
Los endpoints solo existen para medir el funcionamiento del arnés.

Se plantean 10 usuarios virtuales simultáneos con cinco iteraciones cada uno y
máximo de 60 segundos. Son parámetros acotados para ensayar el arnés, no un
perfil representativo ni un objetivo de rendimiento. Se registran los conteos
y latencias de `synthetic_agenda_read` con p50, p95 y p99, además de errores
por operación. No se establecen umbrales. El tiempo incluye cliente, red
loopback y fixture. Las peticiones de identidad quedan separadas por etiqueta.

Para ejecutar posteriormente, con un binario k6 auditado ya disponible y un
puerto local libre, en dos terminales:

```powershell
python -B infra/quality/k6/synthetic_fixture.py --port 18765
```

```powershell
$env:I02_FIXTURE_ORIGIN = 'http://127.0.0.1:18765'
k6 run infra/quality/k6/i02-loopback.js
```

Antes de ejecutar, comprobar versión y procedencia del binario, identidad del
proceso y exclusividad del puerto. Al terminar, detener únicamente el fixture
iniciado para el ensayo. Conservar SHA, SO y arquitectura, versión de k6,
comando, p50/p95/p99, conteo y errores en un informe sin datos privados.

**Verificaciones locales de preparación.** `node --input-type=module --check
< infra/quality/k6/i02-loopback.js` en cmd y análisis sintáctico Python con
`ast.parse` pasaron. Un smoke con servidor efímero en loopback comprobó
identidad, respuesta ficticia y 404 para ruta desconocida. La revisión completa de I02
requiere un fixture de aplicación autorizada con datos sintéticos y sesiones
aisladas, operaciones reales de lectura y escritura, carga NLU/STT por
separado, métricas por operación y consumo de CPU/RAM/I/O. La medición en ARM64
real o emulado, el costo y la recuperación operativa conservan sus propias
evidencias y límites.

## Ensayo del arnés, 18 de diciembre de 2026

- **Primera ejecución, `ea635d2`: FAIL.** El orquestador observó 42 de 50
  respuestas válidas y 8 conexiones rechazadas. El backlog predeterminado
  del servidor era 5; su relación causal es una hipótesis, no una medición.
  El resumen conserva 42 aciertos y 8 fallos, con SHA-256
  `e25b876ffefde3e5059ef224f632b43acafa9da9abd6d0e40ec573492c06d7b4`.
- **Ajuste de laboratorio:** `FixtureServer.request_queue_size = 32`. No se
  cambiaron el escenario, comprobaciones ni respuestas.
- **Repetición: PASS.** k6 2.4.0 Windows AMD64, 10 VU y 50 iteraciones,
  50/50 comprobaciones y cero errores. Para `synthetic_agenda_read`, p50
  3,20435 ms, p95 3,76415 ms y p99 3,792455 ms. Son observaciones de un
  servidor estático loopback, sin umbrales ni extrapolación a la API.
- El servidor se inició con el código de esta rama en puerto loopback
  efímero 62103. `netstat` confirmó que el PID del listener coincidía con
  el proceso de fixture. El cliente se ejecutó con
  `k6 run --no-usage-report --summary-export <temporal> infra/quality/k6/i02-loopback.js`,
  proxies retirados y `NO_PROXY=127.0.0.1`. Se terminó el proceso de fixture
  al finalizar.
- SHA-256 del resumen JSON:
  `ac03af355d5c14c24d0d6b717cf84fe1d7e218c30146ad27f5047e7dfdfa63ff`.
  ZIP de k6 cotejado por el orquestador:
  `aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3`.

## Diseño pendiente: router real y PostgreSQL aislado

**NO EJECUTADO.** El arnés anterior no consulta la aplicación. Para medirla
sin entregar tokens a k6 hace falta un adaptador de laboratorio y un clúster
PostgreSQL descartable previamente migrado; este worktree no tiene instaladas
las dependencias ni preparado ese clúster. No se infieren métricas ni se
cambia el escenario estático hasta validar esos requisitos.

El adaptador debe escuchar solo `127.0.0.1` y exponer una identidad distinta y
rutas fijas de laboratorio, sin aceptar URL, método, cuerpo, cabecera o ruta
arbitrarios del cliente. Asigna de forma determinista los diez VU a diez
identidades ficticias separadas y guarda las sesiones únicamente en memoria.
En cada operación añade internamente el token y el origen de prueba, y llama
por HTTP loopback al router Express real: `POST /api/v1/appointments/list`
con `{ "limit": 10 }`, `POST /api/v1/appointment-search` con
`{ "type": "TIMED", "text": "Fixture" }` y `GET /api/v1/appointments/mine`.
Los dos POST son consultas, no escrituras de agenda. El cliente k6 recibe
solo respuestas sintéticas validadas, nunca tokens ni DSN. Las etiquetas y
latencias se separan por operación; no se proponen umbrales.

El proceso debe exigir `AGENDA_ALLOW_SYNTHETIC_DB=1` y validar antes de
conectar un DSN PostgreSQL con host literal `127.0.0.1`, puerto explícito y
base dedicada `agenda_test`. Loopback por sí solo no demuestra aislamiento:
antes de sembrar datos se debe comprobar que el servidor pertenece al clúster
temporal recién creado para el ensayo y que el directorio de datos y puerto
son exclusivos. Migraciones y limpieza se limitan a ese clúster descartable.
No se inicia ningún servicio ni se cargan datos reales durante este diseño.

Para reutilizar el código productivo, seguir el patrón de
`infra/recovery/local/verify-restored-routes.mts`: ejecutar el probe temporal
junto al backend para resolver las dependencias ya aprobadas y usar
`createOwnedAgendaRouter` y `createOwnedAppointmentSearchRouter` sin modificar
contratos. Crear usuarios, calendarios, citas ficticias y sesiones con el
patrón de `apps/backend/tests/cache-authorization.integration.test.ts`;
verificar que cada respuesta contenga solo la cita de su identidad y que el
adaptador no acepte otras rutas. Al terminar, detener exclusivamente los
procesos iniciados y destruir solo el clúster temporal identificado. Se
necesitan además instalación congelada, migraciones, validación del aislamiento
y una ventana coordinada de ejecución antes de registrar resultados. No se
habilitan mutaciones de agenda ni se afirma recuperación RPO, ARM o capacidad
productiva.

### Adaptador API preparado (sin ejecutar)

`infra/quality/k6/api_fixture.ts` monta el router real y conserva diez
sesiones ficticias únicamente en memoria. `i02-api-loopback.js` realiza cinco
iteraciones por VU para cada lectura fija y registra latencias/errores por
operación. El proxy solo devuelve una comprobación sintética tras verificar
que el calendario y, para la lista, la única cita corresponden al actor.
El POST de listado es una lectura; no se habilitan mutaciones de agenda.

Después de preparar un clúster temporal **nuevo** en puerto exclusivo,
confirmar por PID y `data_directory` que el servidor es ese clúster, migrar
`agenda_test` y obtener por conexión independiente su `system_identifier`.
Este identificador no es una prueba suficiente de aislamiento por sí solo.
Con dependencias existentes instaladas, compilar en un directorio temporal
bajo `apps/backend/node_modules` para resolver las dependencias del backend:

```powershell
New-Item -ItemType Directory -Force apps/backend/node_modules/.cache/i02 | Out-Null
node apps/web/node_modules/esbuild/bin/esbuild infra/quality/k6/api_fixture.ts --bundle --platform=node --format=esm --packages=external --outfile=apps/backend/node_modules/.cache/i02/api-fixture.mjs
$env:AGENDA_ALLOW_SYNTHETIC_DB = '1'
$env:AGENDA_SYNTHETIC_CLUSTER_ID = '<system_identifier del clúster recién creado>'
$env:DATABASE_URL = '<DSN PostgreSQL loopback, usuario y base agenda_test>'
$env:I02_FIXTURE_PORT = '<puerto loopback exclusivo>'
node apps/backend/node_modules/.cache/i02/api-fixture.mjs
```

En otra terminal, sin pasar DSN ni tokens a k6, verificar que el puerto
pertenece al fixture, desactivar proxies y ejecutar con binario auditado:

```powershell
$env:I02_FIXTURE_ORIGIN = 'http://127.0.0.1:<puerto del fixture>'
k6 run --no-usage-report infra/quality/k6/i02-api-loopback.js
```

Detener el adaptador con Ctrl+C y comprobar limpieza y parada de los procesos
propios antes de destruir el clúster temporal identificado. No se ha ejecutado
este adaptador ni se han observado latencias API; la carga mixta, ARM y G10
siguen pendientes. El fallo de un ensayo no debe ocultarse ni confundirse con
el PASS del servidor estático anterior.
