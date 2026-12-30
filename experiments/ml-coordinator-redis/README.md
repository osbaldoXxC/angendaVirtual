# Experimento local de coordinador Redis para ML08

Prototipo de investigación, aislado de aplicaciones y sin política seleccionada. No es un servicio ni está autorizado para producción. No guarda texto, audio, propuestas ni credenciales. Las cuentas y trabajos de las pruebas son identificadores ficticios.

`coordinator.lua` ejecuta admisión, promoción, cancelación, vencimiento, finalización y reinicio en Redis. Mantiene 5 pendientes por cuenta, 20 globales y una activa compartida; el plazo de espera y el de ejecución son independientes (60 s desde el reloj de Redis). El estado cancelado, vencido o interrumpido de una ejecución conserva la plaza hasta la confirmación externa de cese, mediante identidad y generación. Metadatos terminales individuales caducan a los 15 minutos sin renovarse al leer. El estudio compara FIFO y rotación por cuenta como candidatos. Ninguno está seleccionado.

Ejecutar en Linux/WSL con Python 3 y un binario Redis proporcionado expresamente.

```sh
export LD_LIBRARY_PATH=/ruta/aislada/a/librerias
export EXPERIMENT_REDIS_SERVER=/ruta/aislada/a/redis-server
python3 -B experiments/ml-coordinator-redis/test_coordinator.py
python3 -B experiments/ml-coordinator-redis/benchmark.py
python3 -B experiments/ml-coordinator-redis/context_benchmark.py
```

El ejecutor inicia y detiene su propio Redis con puerto 0, socket Unix privado en `/tmp`, persistencia desactivada y directorio temporal aislado. `FLUSHDB` afecta exclusivamente a esa instancia recién creada. Las pruebas no conectan con otros Redis y requieren que el entorno impida persistencia de memoria sensible a nivel de sistema si se llevara más allá de datos ficticios.

El parámetro `stopped` representa un hecho que un supervisor externo confiable debe verificar; Lua no interrumpe ni comprueba procesos. `init` solo puede invocarse tras verificar externamente que no queda ningún worker anterior y tras pérdida de Redis no debe reiniciarse automáticamente. Las épocas deben ser identificadores impredecibles y únicos generados externamente, nunca reciclados. La pérdida de Redis, conexiones y resultados ambiguos exige detener despachos y reconciliar externamente; aquí no se implementa ese supervisor ni autorización por usuario. El script hace varias escrituras: Lua no revierte escrituras previas ante errores de memoria o configuración, por lo que no se demuestra recuperación ante errores parciales ni corrupción arbitraria. Tampoco se demuestra exclusión mutua física, corte efectivo a los 60 s, streaming, reintentos, revocación, rendimiento, consumo, equidad, fallos de red, reinicio real de procesos ni ARM64. El acceso a comandos y claves requiere aislamiento y controles aún por diseñar. No constituye evidencia de cumplimiento de los gates o AP completos.

## Alcance de las mediciones

En [la prueba de cola](benchmark-results.json) se simulan diez cuentas y sesenta trabajos sin audio ni inferencia. Se registran admisiones, rechazos, orden y espera hasta el servicio, CPU y memoria. La política por cuenta desplaza al final las tareas restantes de la cuenta atendida y respeta su orden de llegada. La duración de una sola corrida no determina una elección.

[La prueba de contexto](context-benchmark-results.json) comparte una secuencia sintética entre RAM y Redis y mide tres límites experimentales de turnos. El reloj lógico permite probar la inactividad de 30 minutos. La prueba fuerza aparte la expiración física de una clave. El contador compartido por instancia impide que un escritor de la generación expirada reutilice una revisión anterior mientras la instancia siga viva. No demuestra continuidad del contador ante pérdida del servidor. Se excluyen permisos reales, calidad lingüística y recuperación.
