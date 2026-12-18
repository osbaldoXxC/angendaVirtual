# I02.05 · Preparación de carga sintética local

Estado: **NO EJECUTADO con k6**. La Máquina A no tiene el binario `k6`
disponible en PATH. No se descargó ni instaló ninguna herramienta. Esta
preparación no demuestra capacidad de la aplicación ni de ARM64.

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
identidad, respuesta ficticia y 404 para ruta desconocida. No se ejecutó el
perfil de 10 usuarios ni se registraron latencias. La revisión completa de I02
requiere un fixture de aplicación autorizada con datos sintéticos y sesiones
aisladas, operaciones reales de lectura y escritura, carga NLU/STT por
separado, métricas por operación y consumo de CPU/RAM/I/O. La medición en ARM64
real o emulado, el costo y la recuperación operativa conservan sus propias
evidencias y límites.
