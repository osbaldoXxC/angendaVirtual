# Agenda Virtual · ciclo experimental ML01–ML10

El propietario aprobó las 500 frases iniciales como base. El paquete de 5.000 conserva las 500 originales y añade 4.500 nuevas. El manifiesto registra los SHA-256 de los cuatro archivos entregados por separado. El archivo ZIP se reconstruyó localmente. El HTML de origen se conserva únicamente en el ZIP.

## Ejecución local

En PowerShell, desde la raíz del repositorio, con Python 3.12 para Windows x64 y un entorno virtual activo, instala una vez las dependencias e inicia el ciclo.

```powershell
python -m pip install -r packages/agenda_nlu/requirements-cpu-win-py312.txt
$env:PYTHONPATH = "packages/agenda_nlu/src"
python -m agenda_nlu.auto_pipeline
python -m agenda_nlu.experimental_cli
```

El ciclo guarda datos derivados en %LOCALAPPDATA%\AgendaVirtual\ML\weak. Regenera las entradas en una carpeta temporal y comprueba su identidad antes de reutilizar los experimentos. Si una ejecución se interrumpe, conserva los resultados y comprueba que no quede un proceso activo antes de retirar cycle.lock. Los entrenamientos actuales usan exclusivamente entrenamiento y validación. La prueba automática histórica permanece cerrada.

## Etiquetas y particiones

- Preanotación por reglas, vocabulario y votos de plantilla. Los desacuerdos son indicios de error. Se preservan las filas con contradicciones, casos negativos, incompletos y secuencias, incluidas las que exceden cinco acciones. BIO utiliza puntos de código Unicode e intervalos semiabiertos. El modelo de acción única exige además límites de palabra compatibles.
- La procedencia, familias, textos normalizados y similitud de trigramas determinan grupos conectados. Enlaces adicionales de paráfrasis o diálogo requieren regenerar una versión compatible con el conjunto reservado. Los datos carecen de identidades de hablante y puede haber paráfrasis semánticas sin identificar.
- Partición experimental de 3.489 ejemplos de entrenamiento, 499 de validación, 510 de prueba y 502 reservados en holdout-v1.txt. La selección de modelos y calibración usan validación. El conjunto de prueba automático de una acción contiene 311 filas de solo 8 intenciones.
- El ciclo vigente usa `curated-es-v4` y conserva la validación de `curated-es-v2`. Para las acciones originales parte de la coincidencia entre regla y plantilla, verifica BIO y offsets, convierte el segundo extremo inequívoco de un rango en END_TIME y aparta desacuerdos, ambigüedades, polaridad dudosa, entidades repetidas y secuencias. Las solicitudes explícitas fuera de alcance solo entrenan OUT_OF_SCOPE sin entidades. El archivo versionado de cuarentena retiene las causas de exclusión. El manifiesto fija también el hash de los votos originales.
- Se recalcula cobertura solo con entrenamiento y se añaden ejemplos sintéticos declarados. La referencia inicial v2 contiene 899 originales y 135 sintéticos de entrenamiento. En v3 se apartan 82 casos dudosos, se corrigen 173 anotaciones y se recuperan 122 por gramáticas específicas. Los 939 originales y 132 sintéticos de entrenamiento resultantes se identifican por procedencia. En v4 se recuperan 68 ejemplos adicionales con fecha civil o disponibilidad, tras comprobar familia, procedencia, intención, fechas, duraciones y límites de hora. La preparación inicial v4 conserva 1,007 ejemplos del paquete y 129 sintéticos en entrenamiento, con 2,842 ejemplos apartados. Estas correcciones automáticas no tienen aprobación humana. La validación de 139 filas solo representa cuatro intenciones. Los conjuntos de prueba y reserva no participan en el ajuste. La muestra ciega mantiene la primera referencia congelada.
- BiGRU y BiLSTM se comparan desde cero en tres configuraciones con cinco semillas. Se calibra en validación. Se evalúa un CRF de entidades y se usa en la vista previa si mejora la exactitud conjunta. Ante BIO inválido se conserva la predicción neuronal restringida. Una variante de comandos breves mantiene la arquitectura y semilla seleccionadas y solo se elige si mejora las interpretaciones completas sin reducir aciertos de intención. Las mediciones ONNX son de CPU, lote unitario y sin relleno. Los informes históricos anteriores a la depuración se conservan para trazabilidad.

## Revisión selectiva

El formulario privado de la carpeta ML contiene la clave local. Consérvalo en el equipo del titular. Su firma demuestra acceso a esa copia. El titular revisa hasta 80 casos de entrenamiento priorizados por conflicto, riesgo o incertidumbre y una muestra fija de 48 ejemplos ciegos, sin preanotaciones visibles. Los avances se pueden aprobar parcialmente. Las etiquetas automáticas permanecen identificadas por procedencia.

Guarda las decisiones firmadas Agenda-ML-selectiva*.json en Descargas. El siguiente ciclo verifica versión, firma, texto, vínculos de acción y ámbito. Las decisiones contradictorias quedan apartadas hasta resolverlas. Las correcciones compatibles cambian la huella de desarrollo y generan automáticamente una nueva variante local en curated-*. Las correcciones en conflicto se excluyen. Los casos de diálogo y la referencia ciega quedan en archivos independientes. Las correcciones nunca cambian validación o prueba. La revisión completa del corpus no es un requisito.

La vista previa local separa hasta cinco instrucciones explícitas. El modelo neuronal predice una acción por segmento. El adaptador de voz solo interpreta la revisión vigente con evaluación de incertidumbre resuelta por el servidor. La CLI manual exige ratificación. La síntesis mediante motor local inyectado solo pronuncia mensajes públicos prefijados. Faltan evaluación humana independiente selectiva, cobertura multiacción, pruebas de audio real, TTS y validación en el entorno objetivo. No hay promoción automática. Cualquier operación exige permisos y comprobaciones del backend y las confirmaciones correspondientes.

## Reproducción de los experimentos de intención y referencia

El ciclo compara además el muestreo ponderado de intenciones con el mismo CRF en validación. Se puede omitir mediante `--no-compare-weighted`. Cambiar el muestreo no cambia el modelo activo. Consulta [la evidencia de balanceo](../../../../docs/ml/EVIDENCIA-BALANCEO-INTENCIONES.json).

Para evaluar el enlace experimental con el backend, ejecuta desde la raíz con el entorno Python activo y PYTHONPATH configurado como arriba.

```powershell
python -m agenda_nlu.reference_experiment
$env:AGENDA_SYNTHETIC_REFERENCE_MODEL = "1"
$env:AGENDA_REFERENCE_VERSION = "curated-fc5a1dce61f69c3b"
& ./node_modules/.bin/vitest.cmd run apps/backend/tests/nlu-owned-cancellation.test.ts
```

La versión corresponde al [experimento de referencias](../../../../docs/ml/EVIDENCIA-REFERENCIAS-CITADAS.json). Si se regenera con otros datos, usa el campo `model` devuelto. La prueba obtiene una inferencia PyTorch real sobre una frase ficticia, resuelve el título con un cliente simulado y descarta la propuesta sin confirmar. La variante de referencias sigue aislada por su menor concordancia global y por la falta de cancelaciones de referencia en validación. El adaptador no expone una ruta pública. Las escrituras requieren autoridad RPO vigente y la integración con PostgreSQL sigue pendiente.

## Citas con hora

`agenda_nlu.creation_candidate.creation_candidate` devuelve un borrador solo si el modelo reconoce la intención de creación y los datos explícitos son compatibles. Por ejemplo, «Agenda “Revisión” el 2028-05-20 de 14:30 a 15:30, para revisar facturas, en oficina, modalidad: virtual». Los fragmentos se conservan en el texto original. Los IDs, la visibilidad, la zona horaria y las confirmaciones quedan fuera de la predicción. Para verificar el intercambio en memoria ejecuta desde la raíz con el entorno Python activo.

```powershell
$env:PYTHONPATH = "packages/agenda_nlu/src"
$env:AGENDA_SYNTHETIC_CREATION_MODEL = "1"
& ./node_modules/.bin/vitest.cmd run apps/backend/tests/nlu-creation-python.test.ts apps/backend/tests/nlu-timed-creation.test.ts
```

El primer archivo usa el modelo local seleccionado y el segundo simula las transacciones del backend. No se crean citas reales.

## Turno textual experimental

Desde la raíz, con Python del entorno de entrenamiento activo, usa el modelo local verificado. La prueba de referencias usa la versión experimental indicada arriba y comprueba su relación con la base. Los datos de ensayo son ficticios. Estas pruebas no miden calidad sobre el conjunto independiente.

```powershell
$env:PYTHONPATH = "packages/agenda_nlu/src"
$env:AGENDA_PYTHON = (Get-Command python).Source
$env:AGENDA_SYNTHETIC_TEXT_MODEL = "1"
$env:AGENDA_SYNTHETIC_CREATION_MODEL = "1"
$env:AGENDA_SYNTHETIC_REFERENCE_MODEL = "1"
$env:AGENDA_REFERENCE_VERSION = "curated-fc5a1dce61f69c3b"
& $env:AGENDA_PYTHON -m unittest discover -s packages/agenda_nlu/tests -p test_text_turn.py
& ./node_modules/.bin/vitest.cmd run apps/backend/tests/nlu- --maxWorkers=1
```

`python -m agenda_nlu.text_turn` recibe por entrada estándar un objeto JSON con el único campo `text`. Devuelve una respuesta JSON. Los límites de cada paso se expresan en puntos de código del texto completo, con fin exclusivo. Las entidades se refieren al paso correspondiente. Las creaciones de un mismo turno reutilizan los pesos de PyTorch en memoria. La salida solo sirve para preparar propuestas o pedir aclaraciones.

## Ponderación de la pérdida y rechazo

Ejecuta `python -m agenda_nlu.weighted_experiment --loss-weighting` y luego `python -m agenda_nlu.rejection_probe` con el entorno anterior. La primera orden entrena desde cero durante cinco épocas, conserva todos los ejemplos de entrenamiento y pondera solo la pérdida de intención. La segunda compara las predicciones del clasificador con la política de alcance sobre casos sintéticos conocidos. Los resultados se guardan en `docs/ml/EVIDENCIA-PERDIDA-INTENCIONES.json` y `docs/ml/EVIDENCIA-RECHAZO-SINTETICO.json`.

En los 139 ejemplos de validación automática, el modelo con pérdida ponderada pasó de 77 a 79 interpretaciones exactas con entidades CRF. Ningún ejemplo de esa partición tenía la etiqueta de rechazo. En los 12 casos sintéticos el clasificador pasó de 6 a 4 rechazos correctos. Las reglas interceptaron los 12 y respetaron los tres títulos de control. Se mantiene la versión base. Estos casos son regresiones conocidas y no deben incorporarse como evaluación independiente ni usarse para afirmar calidad oficial.
