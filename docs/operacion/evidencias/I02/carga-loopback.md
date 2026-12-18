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
