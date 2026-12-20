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

## Diseño de la campaña con router real y PostgreSQL aislado

**NO EJECUTADO.** El arnés anterior no consulta la aplicación. Para medirla
sin entregar tokens a k6 hace falta un adaptador de laboratorio y un clúster
PostgreSQL descartable previamente migrado. La primera ejecución de la
campaña distingue el arnés estático de las lecturas del router y documenta
los límites de la medición local.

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
Usar exclusivamente datos sintéticos durante el ensayo.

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

### Adaptador API y ejecución local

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

Detener el adaptador y el PostgreSQL del ensayo. Comprobar que ninguno de sus
puertos queda abierto y conservar los informes sin datos de sesión.

**Ejecución del 18 de diciembre de 2026.** Windows AMD64, Node.js del
monorepo, PostgreSQL 18.7 portable con las 78 migraciones de `a99abd0` y
k6 2.4.0. Se comprobaron PID, `data_directory` e identidad de cada clúster
temporal nuevo. La primera prueba de arranque devolvió 502 para la lectura
POST. El fixture omitía la cabecera `X-Agenda-CSRF` que requiere el router
web. `b4413a8` añade esa cabecera al POST del laboratorio y conserva la
verificación normal del router.

La ejecución documentada en `b4413a8` usó un clúster nuevo y retiró las
variables de conexión de PostgreSQL del entorno antes de lanzar k6. Pasaron
100/100 comprobaciones, 50 por ruta. Cada VU comprobó el calendario y la cita
que le correspondían, sin recibir datos de otra identidad. El tiempo incluye
el adaptador y dos saltos HTTP locales. Los percentiles se calculan por
interpolación lineal sobre las muestras de cada operación.

| Operación | Lecturas | Errores | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `POST /api/v1/appointments/list` | 50 | 0 | 25,348 | 158,449 | 205,852 |
| `GET /api/v1/appointments/mine` | 50 | 0 | 20,801 | 25,695 | 31,966 |

Resumen SHA-256 `0e716fe2c8dada13aeb860c074bd6933f2de91362fc6c469ffaeb5e130c6f03a`.
Muestras SHA-256 `996d8ce518c88122dcce77919788dd001b72414de358df219844fa0a2dea8e0a`.
Se detuvieron ambos procesos del ensayo. Faltan búsqueda, carga mixta,
medición de recursos, ARM64 y la campaña completa G10.

## Campaña combinada de lecturas y búsquedas

En el árbol de db145b2, k6 2.4.0 ejecutó 50 iteraciones desde Windows AMD64 (10 VU × 5) con PostgreSQL 18.7 temporal y 78 migraciones. Cada iteración pasó por la API real en loopback y comprobó calendario y cita por actor en el adaptador. La búsqueda exacta usó una palabra compartida entre los diez calendarios de la fixture. La tolerante usó un error ortográfico de dos ediciones. El arnés devolvió solo un recibo sintético por operación y no entregó tokens a k6. Pasaron 200/200 comprobaciones y las 201 solicitudes HTTP, incluida la comprobación inicial de identidad.

| Operación | Lecturas | Errores | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `POST /api/v1/appointments/list` | 50 | 0 | 59,592 | 216,667 | 223,120 |
| `GET /api/v1/appointments/mine` | 50 | 0 | 46,713 | 76,573 | 78,594 |
| `POST /api/v1/appointment-search/` | 50 | 0 | 48,159 | 82,414 | 88,570 |
| `POST /api/v1/appointment-search/tolerant/` | 50 | 0 | 49,325 | 58,563 | 62,502 |

Comando `k6 run --no-usage-report --summary-export <resumen> --out json=<muestras> infra/quality/k6/i02-api-loopback.js`. Resumen SHA-256 `dceabc53b40ca998c96057fea9911dce270dbe7127644bd4a51413a573a6bb7d`; muestras SHA-256 `b72f1c54b7321791d6aee4c9ba2ef5af04d8cd743baa6f2de83efba357c3114a`. La latencia incluye el adaptador y dos saltos HTTP locales. Se detuvieron la aplicación de laboratorio y su clúster temporal. G10 sigue parcial. Faltan mutaciones, carga simultánea de inferencia, métricas de recursos y el candidato ARM64.

## Backend ARM64 emulado en una pila mixta

El código `2b27c97` del adaptador anterior se empaquetó con esbuild 0.28.2. Node 24.22.3 informó `linux/arm64` al arrancar mediante QEMU user-mode 10.2.1. Se utilizó la imagen Node Linux ARM64 fijada en el Dockerfile de I01, `sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54`. Se montó `qemu-aarch64` de solo lectura y se invocó explícitamente como proceso inicial. Su SHA-256 fue `d1e62de58bc53965da495299ed52788620f23850e59b4dfdc0fd7371d51d601a`. Esto funciona sin modificar el registro de intérpretes del host.

El backend ARM64, PostgreSQL 18.7 AMD64 (78 migraciones) y el generador Node 24.22.3 AMD64 compartieron un namespace de red Docker. La aplicación y el generador circularon exclusivamente por loopback. Diez usuarios sintéticos hicieron cinco iteraciones de cuatro lecturas cada uno. Pasaron **200/200** comprobaciones de identificación, calendario y cita propia. La base y el backend se detuvieron tras el ensayo.

| Operación | Lecturas | Errores | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Listado | 50 | 0 | 651,865 | 3.657,355 | 3.852,648 |
| Calendario propio | 50 | 0 | 560,555 | 1.007,811 | 1.086,670 |
| Búsqueda exacta | 50 | 0 | 558,056 | 814,161 | 874,560 |
| Búsqueda tolerante | 50 | 0 | 544,416 | 1.576,471 | 2.303,035 |

Para repetir, empaquetar `infra/quality/k6/api_fixture.ts` con esbuild `bundle: true`, `platform: "node"`, `format: "esm"` y resolución adicional en `apps/backend/node_modules`. Incluir en el banner `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);`. Arrancar la base como en la campaña previa y ejecutar el paquete ARM64 en su namespace con el puerto de fixture `18767`. Ejecutar `node infra/quality/k6/i02-node-loopback.mjs` con Node AMD64 en el mismo namespace. Bundle medido SHA-256 `d534d1ad1bce5332f38776d6baa2688c55f67a88d55c97e03194e9f04ef6d12d`; generador medido SHA-256 `dc8f3aeb03df21bc2a69c4afc2b45d168e6e1253d5c99141deeea80b60c45627`. El generador versionado conserva la carga y usa un mensaje de éxito genérico.

Se midieron lecturas cortas bajo emulación con otras verificaciones en el host. No se comparan las cifras con k6 AMD64 ni con objetivos Graviton. G10 conserva como pendientes las mutaciones, la inferencia concurrente y los recursos; G11 mantiene pendiente repetir la recuperación con PostgreSQL ARM64.

## Campaña mixta de citas civiles con custodia sintética

El ejecutador `infra/quality/k6/i02-mixed.ps1` construye el mismo paquete para Linux AMD64 y Linux ARM64 bajo QEMU. Después de aplicar las 78 migraciones a PostgreSQL 18.7 AMD64 desechable, ejecuta el servidor Express y el generador de solicitudes en un proceso Node 24.22.3. Ambos se comunican por HTTP en loopback. La aplicación verifica la identidad del clúster antes de crear las sesiones o preparar escrituras. El ensayo usa el router de citas civiles y la autoridad de recuperación de laboratorio con evidencia firmada ficticia. La custodia externa se verificará por separado.

Cada ejecución tuvo **49 comprobaciones HTTP para diez propietarios**. Se verificaron diez altas, diez repeticiones idempotentes, 19 consultas propias, nueve lecturas ajenas rechazadas y un 503 durante la contención controlada. Mientras la primera escritura estaba preparada, la segunda devolvió 503 y su propietario quedó con cero citas. Al completar la primera, la segunda se ingresó con la misma clave. La comprobación posterior leyó diez identificadores distintos y exactamente una cita por propietario en PostgreSQL. Las operaciones restantes intercalaron altas con lecturas propias y ajenas.

| Operación | Muestras | p50 AMD64 (ms) | p95 AMD64 (ms) | p50 ARM64 emulado (ms) | p95 ARM64 emulado (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Alta civil | 10 | 23,555 | 71,823 | 202,158 | 966,702 |
| Detalle propio | 19 | 5,190 | 19,995 | 34,008 | 235,015 |
| Detalle ajeno rechazado | 9 | 9,281 | 25,662 | 95,737 | 257,861 |
| Repetición idempotente | 10 | 10,871 | 13,680 | 57,778 | 67,606 |
| Escritura rechazada durante contención | 1 | 9,870 | 9,870 | 120,110 | 120,110 |

Los percentiles usan rango más próximo. El RSS máximo del proceso conjunto fue **201.360 KiB** en AMD64 y **389.180 KiB** en ARM64 emulado. La medida incluye aplicación, generador y entorno de ejecución, con el coste de emulación en ARM64. El paquete ejecutado tuvo SHA-256 `450056d096f1bcf73c7db3bf230752d122801d0675e6caf538820a6ab0f1c85e`. Los puertos y contenedores pertenecen solo al ensayo. El ejecutador usa imágenes fijadas y comprueba la huella del QEMU auditado.

```powershell
./infra/quality/k6/i02-mixed.ps1 -Arch amd64
./infra/quality/k6/i02-mixed.ps1 -Arch arm64 -QemuPath <ruta-del-binario-auditado>
```

**G10 parcial.** La campaña verifica escrituras protegidas y lecturas concurrentes en laboratorio. Quedan pendientes la inferencia simultánea, el perfil sostenido de recursos y la carga nativa de destino como deuda de I02/I03. Las cifras describen este ensayo local y no constituyen umbrales de producción.

## Carga mixta en cinco tramos de custodia sintética

Se ejecutaron 100 rondas, en tramos de 20 sobre un clúster PostgreSQL sintético desechable por arquitectura. Cada tramo obtiene su propia prueba de custodia y crea, usa y elimina diez cuentas ficticias. Cada ronda exige que la escritura concurrente rechazada deje intacto el número de citas del propietario, comprueba el aislamiento entre cuentas y verifica que el reintento devuelva el recibo original sin duplicar filas. El contador valida 49 solicitudes por ronda.

Una primera corrida ARM64 de 100 rondas con una sola prueba de custodia devolvió HTTP 503 al reintentar una escritura. La prueba de custodia sintética tiene 60 s de vigencia. El ejecutador por tramos conserva ese plazo y registra por separado el tiempo de las operaciones y el tiempo total, que comprende el relevo y la limpieza de cada tramo.

```powershell
./infra/quality/k6/i02-mixed.ps1 -Arch amd64 -Rounds 100 -RoundsPerCustody 20
./infra/quality/k6/i02-mixed.ps1 -Arch arm64 -Rounds 100 -RoundsPerCustody 20 -QemuPath <ruta-del-binario-auditado>
```

SHA-256 del paquete `6368e3005136030a4d1e13f3978ae0b4f400818ffa3ef062f536adc7a024edb3`.

Las dos ejecuciones pasaron las 4.900 comprobaciones HTTP. Los valores de latencia están en milisegundos y usan el rango más próximo.

| Operación | Muestras por arquitectura | p50 AMD64 | p95 AMD64 | p50 ARM64 emulado | p95 ARM64 emulado |
| --- | ---: | ---: | ---: | ---: | ---: |
| Escritura concurrente rechazada | 100 | 1,070 | 1,840 | 9,455 | 18,127 |
| Alta protegida | 1.000 | 10,402 | 14,314 | 59,660 | 93,244 |
| Lectura propia | 1.900 | 3,688 | 5,605 | 20,763 | 42,132 |
| Lectura ajena rechazada | 900 | 3,728 | 5,833 | 28,364 | 46,307 |
| Reintento idempotente | 1.000 | 6,557 | 9,146 | 33,391 | 49,410 |

| Recurso | AMD64 | ARM64 emulado |
| --- | ---: | ---: |
| Tiempo total de campaña | 22,115 s | 139,223 s |
| Tiempo entre solicitudes y comprobaciones en los cinco tramos | 21,219 s | 126,264 s |
| CPU de usuario durante los tramos | 12,240 s | 125,299 s |
| CPU de sistema durante los tramos | 2,714 s | 7,694 s |
| RSS máximo al terminar la campaña | 449.996 KiB | 655.056 KiB |

CPU y RSS corresponden al proceso conjunto de Express y el generador. El RSS es un máximo acumulado informado por `process.resourceUsage()`. En el ensayo preliminar ARM64, el RSS instantáneo de Node devolvió cero bajo QEMU y se descartó como métrica. PostgreSQL se ejecutó por separado en AMD64 y queda fuera de estas cifras.

G10 sigue parcial. La evidencia de AP771 cubre lecturas, escrituras protegidas y consumo del proceso durante una campaña más larga en laboratorio. AP773 queda parcial hasta ensayar la inferencia simultánea. Queda pendiente un perfil con la arquitectura física de destino. El ensayo tampoco mide renovación continua de custodia ni establece umbrales productivos.

## Carga de agenda simultánea con inferencia sintética en el anfitrión

Se repitió el perfil de 100 rondas y cinco custodias con el mismo paquete. El lanzador inició primero un proceso Python en Windows y esperó a que completara una inferencia antes de abrir la pila de agenda. PyTorch 2.12.0+cpu ejecutó `infer_batch` con un BiGRU de 32 dimensiones de incrustación y 24 unidades ocultas, semilla 7, un hilo de inferencia y un hilo entre operaciones. Se usaron tres frases ficticias y pesos inicializados para el ensayo. El lanzador comprobó que el proceso siguiera activo hasta terminar la carga y lo detuvo al cerrar la pila. Los totales de inferencia incluyen el arranque y la retirada del laboratorio.

```powershell
./infra/quality/k6/i02-mixed-inference.ps1 -Arch amd64 -Rounds 100 -RoundsPerCustody 20
./infra/quality/k6/i02-mixed-inference.ps1 -Arch arm64 -Rounds 100 -RoundsPerCustody 20 -QemuPath <ruta-del-binario-auditado>
```

El primer arranque falló porque la opción Python `-s` excluía la instalación local de PyTorch. El ensayo final usó la instalación existente. No hizo falta descargar dependencias o pesos.

| Operación HTTP | Muestras por arquitectura | p95 AMD64 sin/con inferencia (ms) | p95 ARM64 emulado sin/con inferencia (ms) |
| --- | ---: | ---: | ---: |
| Escritura concurrente rechazada | 100 | 1,840 / 1,881 | 18,127 / 53,627 |
| Alta protegida | 1.000 | 14,314 / 15,706 | 93,244 / 101,691 |
| Lectura propia | 1.900 | 5,605 / 6,409 | 42,132 / 45,240 |
| Lectura ajena rechazada | 900 | 5,833 / 6,119 | 46,307 / 51,047 |
| Reintento idempotente | 1.000 | 9,146 / 10,015 | 49,410 / 51,868 |

Cada arquitectura completó 4.900 comprobaciones. La campaña concurrente duró 24,686 s en AMD64 y 157,183 s en ARM64 emulado. Los máximos de RSS de la agenda y el generador juntos fueron 480.016 y 664.472 KiB, respectivamente. El proceso Python completó 39.027 y 211.232 inferencias en 31,656 y 166,844 s y registró 30,734 y 163,906 s de CPU.

AP773 y G10 avanzan con evidencia de competencia local por CPU. El proceso Python ejecutó el paso de inferencia en el anfitrión y no recibió peticiones desde el backend. Quedan pendientes el modelo entrenado en la ruta ML08 normal, el recorrido con voz y Redis, y la validación nativa de destino. Los p95 son observaciones de este laboratorio, sin umbral productivo asociado.

## Recursos de PostgreSQL durante la carga mixta

El perfil optativo `-MeasurePostgres` registra `cpu.stat` y `memory.peak` del cgroup v2 de PostgreSQL antes y después de la carga. El delta de CPU comienza después de aplicar las migraciones. La memoria es un máximo acumulado del contenedor e incluye el arranque y las migraciones. Los valores corresponden al contenedor PostgreSQL y se pueden leer junto a las métricas del proceso Node y del motor Python.

```powershell
./infra/quality/k6/i02-mixed.ps1 -Arch amd64 -Rounds 5 -MeasurePostgres
./infra/quality/k6/i02-mixed-inference.ps1 -Arch arm64 -Rounds 30 -RoundsPerCustody 10 -QemuPath <qemu-auditado> -PythonPath <python-local> -MeasurePostgres
```

| Ensayo | Comprobaciones HTTP | CPU PostgreSQL durante la carga | Pico PostgreSQL antes / después |
| --- | ---: | ---: | ---: |
| Node AMD64 | 245 | 536.563 µs | 148.905.984 / 151.633.920 bytes |
| Node ARM64 emulado e inferencia en el anfitrión | 1.470 | 4.254.224 µs | 95.629.312 / 123.908.096 bytes |

PostgreSQL 18.7 fue AMD64 en ambos casos. La ejecución ARM64 registró 44.776 inferencias sintéticas y 71,050 s de campaña, con p95 de 315,055 ms en altas protegidas y 102,719 ms en lecturas propias. Los perfiles tienen distinta carga y entorno. Se conserva G10 parcial hasta validar el recorrido NLU habitual y la operación nativa.
