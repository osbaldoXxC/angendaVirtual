# Evaluación sintética de voz

Desde la raíz se puede reproducir la medición con PowerShell 7 en Windows, System.Speech, Python 3.12 y los modelos locales indicados en [la evidencia de Vosk](../../../docs/ml/EVIDENCIA-STT-SINTETICO.json). La prueba del backend usa el candidato de subpalabras descrito más abajo y necesita el entorno de PyTorch en `~/.codex/venvs/agenda-torch` y el ciclo de desarrollo local verificado.

```powershell
$lab = Join-Path $env:LOCALAPPDATA 'AgendaVirtual/ML/stt-lab'
$python = Join-Path $lab 'venv/Scripts/python.exe'
$model = Join-Path $lab 'vosk-model-small-es-0.42'
foreach ($voice in 'Microsoft Helena Desktop','Microsoft Pablo') {
    & ./packages/agenda_nlu/experiments/Measure-SyntheticStt.ps1 -Voice $voice -Python $python -Model $model
}
$env:AGENDA_SYNTHETIC_VOICE_MODEL = '1'
& ./node_modules/.bin/vitest.cmd run apps/backend/tests/nlu-text-turn.test.ts --maxWorkers=1
```

El generador usa ocho frases ficticias. Repite cada frase con ruido uniforme de semilla fija. El audio PCM16 mono de 16 kHz pasa por memoria a un proceso nuevo por muestra. Los resultados agregados comparan cada texto normalizado y cuentan la presencia literal de los términos críticos. La latencia incluye el arranque del proceso y la carga del modelo. La prueba integrada utiliza sesión y base de datos simuladas y comprueba el rechazo de un correo personal y la revisión de una cita tras corregir el texto.

Ambas voces corresponden a es-ES. Quedan pendientes la evaluación con hablantes de español de México, micrófonos físicos y las mediciones de capacidad conjunta en el entorno ARM64 autorizado. La selección del motor continúa abierta.

## Entrenamiento y comparación de intenciones

Con el ciclo local de desarrollo ya seleccionado, ejecuta desde la raíz en el entorno de entrenamiento.

```powershell
$env:PYTHONPATH = "packages/agenda_nlu/src"
$python = Join-Path $HOME '.codex/venvs/agenda-torch/Scripts/python.exe'
& $python -m agenda_nlu.subword_experiment --expand
```

El comando genera ejemplos sintéticos para las 15 intenciones con menos de diez ejemplos de entrenamiento en el desarrollo de referencia. Agrupa por plantilla y descarta la familia completa ante coincidencias con otras menciones. Comprueba los roles semánticos, los límites de entidades y la procedencia antes de entrenar. La comparación BiGRU conserva la configuración y semilla de la base. El segundo candidato aprende una clasificación lineal en PyTorch sobre frecuencias TF-IDF de palabras y grupos de caracteres. La validación selecciona la época, la temperatura y el extractor CRF. Los archivos de evaluación independiente quedan reservados para la revisión selectiva del propietario.

La evidencia registra por separado el [comparador recurrente](../../../docs/ml/EVIDENCIA-INTENCIONES-ESCASAS.json) y el [clasificador de subpalabras](../../../docs/ml/EVIDENCIA-SUBPALABRAS.json). La validación automática cubre creación, modificación, consulta y disponibilidad. Las 56 frases sintéticas de diagnóstico prueban las 28 intenciones en desarrollo. Los doce casos conocidos de rechazo sirven para detectar regresiones. Las mediciones de ONNX e INT8 corresponden solo a la capa lineal de intenciones, con entradas TF-IDF ya calculadas.

El anfitrión de pruebas puede seleccionar `experimental-subwords` en `pythonTextInference`. El proceso recibe el texto por entrada estándar y verifica los hashes de los artefactos locales antes de cargar el modelo y el CRF. La integración de voz utiliza ese candidato para comprobar el paso por Vosk, revisión, rechazo, corrección a una cita ficticia y confirmación individual en una base simulada. La promoción del modelo oficial sigue pendiente de evaluación independiente y de los criterios de aceptación.

### Recuperación de anotaciones del corpus original

Con el mismo entorno, ejecuta `& $python -m agenda_nlu.subword_experiment --recover`. La recuperación solo considera filas de entrenamiento en cuarentena por ambigüedad o voto insuficiente. Ocho gramáticas contrastan el texto completo con la plantilla, el voto y la procedencia originales. Quedan fuera los conflictos, las fechas imposibles y las anotaciones incompatibles. Se conserva el identificador, el grupo y el hash con `annotation_method=source-grammar-es-v1` y `reviewed_by_human=false`. La copia de validación debe conservar exactamente sus bytes.

La [comparación recurrente](../../../docs/ml/EVIDENCIA-CORRECCION-ORIGINALES.json) y el [experimento de subpalabras](../../../docs/ml/EVIDENCIA-SUBPALABRAS-CORREGIDAS.json) quedan separados de la ejecución anterior. Al incorporar 122 originales y recalcular la ampliación se agregaron 81 sintéticos. Cambiaron tanto los ejemplos recuperados como la composición de la ampliación. La combinación obtuvo 83 aciertos completos de 139 frente a 92 en el candidato previo. La integración experimental conserva el candidato previo.

### Comparación por familias de entrenamiento

Ejecuta `& $python -m agenda_nlu.family_experiment` después de `--recover`. Tres rondas reservan por turno grupos completos, uniendo familias con texto normalizado coincidente. Cada ejemplo de entrenamiento aporta exactamente una predicción de una red que no vio su grupo. Cada red aprende su propio vocabulario y entrena veinte épocas. El F1 macro se calcula acumulando las predicciones de las tres rondas para incluir las 28 intenciones, incluso cuando una ronda concreta carece de ejemplos de alguna intención. La temperatura positiva no interviene en la elección de la clase.

La [comparación](../../../docs/ml/EVIDENCIA-VALIDACION-FAMILIAS.json) contrasta el modelo original, el peso inverso a la raíz del tamaño de familia, el prefijo de la instrucción y la combinación de ambas opciones. La selección usa el F1 macro y desempata por rechazos omitidos, rechazos incorrectos y aciertos. Las 139 filas externas de validación se utilizan después para calibrar el ajuste final, comparar CRF y comprobar la exportación. Los diagnósticos sintéticos y la evaluación independiente quedan fuera de la selección. El servidor puede solicitar `experimental-families` de forma explícita. La ruta predeterminada sigue intacta y los resultados internos no acreditan calidad de producción.

### Aprendizaje activo sin puntuar una frase con su propia familia

Con `& $python -m agenda_nlu.family_experiment --review` la comparación reutiliza las predicciones de la configuración seleccionada. Para reconstruir solo las tres rondas seleccionadas ejecuta `& $python -m agenda_nlu.family_review`. En cada ronda se fijan las épocas y la temperatura a priori. Ninguna etiqueta de las filas reservadas interviene en el ajuste de esa ronda. El margen y la confianza sin calibrar sirven solo para ordenar la revisión.

El formulario personal en `%LOCALAPPDATA%\AgendaVirtual\ML` concentra hasta 32 borradores originales de entrenamiento y conserva la misma muestra independiente de hasta 48 casos sin sugerencias. No lo compartas porque contiene la clave local de aprobación. Los borradores son automáticos y se validan antes de escribir el HTML. La revisión parcial exportada por el propietario se procesa desde Descargas mediante `agenda_nlu.auto_pipeline`. Una discrepancia del modelo no equivale a una corrección aprobada.

### Inferencia cuantizada integrada

El servidor de pruebas selecciona `experimental-int8` para ejecutar la capa de intenciones ONNX INT8 en CPU con el CRF verificado. El proceso reconstruye los grupos TF-IDF con NumPy y los IDF originales. No importa PyTorch ni scikit-learn en esa ruta. Lee el contenedor NPZ original y solo deserializa los IDF. El tamaño del archivo ONNX excluye vocabularios, NPZ, CRF y bibliotecas.

El comando `& $python -m agenda_nlu.compact_benchmark` comprueba las entradas numéricas, la intención y las entidades sobre cada frase de validación. Cronometra tres consultas por alternativa en procesos nuevos, con importaciones y comunicación por tuberías. La [evidencia de inferencia local](../../../docs/ml/EVIDENCIA-INFERENCIA-INT8.json) corresponde a Windows x64. La confianza puede variar y los tiempos no miden el servicio de producción, la cola, la transcripción ni la base de datos. El ensayo de voz del backend utiliza esta ruta para consultar el día siguiente según la zona horaria del propietario con la transcripción revisada sin cambios.

### Estabilidad con cinco semillas

Tras la comparación entre familias, ejecuta `& $python -m agenda_nlu.seed_experiment`. Se reutiliza la semilla 505 tras verificar sus artefactos. Las semillas 101, 202, 303 y 404 entrenan desde cero con las mismas filas, ponderaciones y épocas. La evaluación de cada miembro usa el mismo CRF. Se verifica que coincidan los vocabularios, los IDF y el orden de intenciones antes de promediar los pesos sin calibrar. El promedio se calibra una sola vez y se exporta como capa lineal única.

Los [resultados de estabilidad](../../../docs/ml/EVIDENCIA-ESTABILIDAD-SEMILLAS.json) reflejan la variabilidad debida a las semillas sobre una única partición de desarrollo. Los miembros discreparon en diez intenciones de las 139 filas de validación. El promedio acertó una instrucción completa más que el miembro 505. Este experimento no cambia el modelo seleccionado por el servidor.

### Alcance de los turnos de prueba

El texto y la voz revisada permiten consultar la agenda diaria propia, consultar ocupación parcial de una agenda delegada y preparar propuestas individuales de creación con hora y cancelación por título. Los días relativos usan una referencia del servidor por turno y la zona indicada. La autorización y la vigencia se vuelven a comprobar con la hora actual. El formulario de aclaración solo modifica el texto editable. El backend valida de nuevo el mensaje y exige confirmación individual para cada propuesta.

Las pruebas locales usaron transacciones simuladas y voces sintéticas. Quedan pendientes la evaluación ciega selectiva, la verificación con PostgreSQL en un entorno sintético autorizado, los ensayos de voz en dispositivos objetivo y la verificación de recuperación para habilitar escrituras ordinarias. La ejecución del coordinador en producción y la activación oficial permanecen deshabilitadas.

### Ampliación según errores entre familias

Ejecuta `& $python -m agenda_nlu.repair_experiment` después de la comparación por familias. El generador selecciona intenciones con menos del 60 % de aciertos sobre sus propios ejemplos de desarrollo. Es una heurística de ampliación. Las plantillas validan roles, límites Unicode y alcance, y se descartan por familia si el texto o la estructura coinciden con ejemplos reservados. Cada ronda conserva exactamente los identificadores de validación interna y recibe la ampliación solo en entrenamiento.

Los [resultados de ampliación](../../../docs/ml/EVIDENCIA-AMPLIACION-POR-FAMILIAS.json) son diagnósticos adaptativos porque esas rondas también sirvieron para detectar las carencias. Se conservan el conjunto de validación externo de 139 frases y los dos CRF anteriores para aislar el efecto del cambio en intención. El aumento de rechazos erróneos sigue registrado. Las métricas no sustituyen la evaluación independiente.

### Corrección semántica de BIO

`& $python -m agenda_nlu.refined_experiment` reconstruye las dos capas con las frases de la ampliación por familias y aparta los casos dudosos. Las reglas operan únicamente en entrenamiento automático, preservan el texto y su procedencia y registran el hash de la anotación anterior. Una respuesta del propietario queda protegida. Se corrigen, entre otros casos, horas de fin, enlaces de mapas y títulos o referencias literales completos. El [experimento refinado](../../../docs/ml/EVIDENCIA-REFINAMIENTO-BIO.json) no activa los pesos generados.

`& $python -m agenda_nlu.entity_differences` distingue [omisiones, adiciones y diferencias de límites](../../../docs/ml/EVIDENCIA-DIFERENCIAS-BIO.json) sin cambiar ninguna etiqueta de validación. Una secuencia BIO inválida provoca abstención y cuenta como fallo de entidad y de marco completo. Las referencias automáticas pueden omitir entidades necesarias. Las predicciones adicionales son discrepancias que no permiten decidir por sí solas si el modelo acertó. El cambio de precisión exige evaluación independiente antes de promover esta variante.

### Comparación recurrente con etiquetas depuradas

Desde la raíz y con `PYTHONPATH=packages/agenda_nlu/src`, ejecutar `& $python -m agenda_nlu.recurrent_refinement` en el entorno de PyTorch con el paquete preparado. Se verifica la huella de los 139 ejemplos de validación antes de comparar tres configuraciones con cinco semillas cada una. La [evidencia](../../../docs/ml/EVIDENCIA-RECURRENTE-REFINADA.json) registra 106 intenciones correctas y 37 interpretaciones completas, o 41 al extraer entidades con CRF. La temperatura elegida fue 0,75. La comprobación ONNX cubre tres ejemplos. La validación automática solo incluye cuatro intenciones y no acredita rendimiento independiente. El comando deja intactos los conjuntos de prueba y reserva y mantiene el candidato en uso.

### Creación por dictado

La prueba de voz con `AGENDA_SYNTHETIC_VOICE_MODEL=1` en `nlu-text-turn.test.ts` genera audio ficticio en RAM y usa Vosk e INT8 locales. Un ejemplo admitido es «crea una cita titulada revisión mañana a las tres y media de la tarde para revisar facturas en oficina modalidad virtual». Se exige revisar la transcripción y confirmar la propuesta por separado. El backend vuelve a interpretar las horas y valida los fragmentos literales. El dictado sin puntuación requiere un título explícito, día relativo, horario inequívoco y delimitadores para motivo, lugar y modalidad. Para citas presenciales se añade la dirección. No se infiere una hora si falta distinguir mañana y tarde. Las pruebas simulan la base de datos.

### Entrenamiento por familias y reanudación

Con el entorno PyTorch anterior, ejecutar `& $python -m agenda_nlu.regularization_experiment`. Las [cinco configuraciones](../../../docs/ml/EVIDENCIA-REGULARIZACION.json) comparten tres particiones internas por familia sobre 1,531 ejemplos de entrenamiento. Los puntos de control privados se validan por huella del código, datos, partición y parámetros antes de reutilizarlos. Se descartan los ajustes que aumentan los rechazos indebidos o las omisiones de rechazo en el paquete o en su ampliación. Con descarte aleatorio de características del 25 % durante entrenamiento, se acertaron 689 de 939 intenciones del paquete frente a 674 de referencia. Esta métrica mide el clasificador sin el filtro de alcance. Persisten 48 omisiones de rechazo en el paquete. INT8 conservó las decisiones de intención de las 139 filas de validación automática. No se ha autorizado una promoción con estos resultados.

### Ampliación de fechas civiles y disponibilidad

Ejecutar `& $python -m agenda_nlu.civil_experiment` tras la regularización. El [experimento](../../../docs/ml/EVIDENCIA-AMPLIACION-CIVIL.json) incorpora únicamente las 68 anotaciones recuperadas de cuatro familias a la base experimental de 1,531 ejemplos. Se conserva el resto del entrenamiento para aislar el efecto de la ampliación. Requiere que sigan vigentes las etiquetas iniciales del paquete. Se valida que no cambie la referencia automática de 139 frases y se comparan los dos clasificadores INT8 con ambos extractores.

El nuevo clasificador obtuvo 131 aciertos de intención frente a 128. Con cualquiera de los clasificadores, las interpretaciones completas pasaron de 38 a 35 al sustituir el extractor, aunque el F1 micro de entidades subió. La validación solo abarca cuatro intenciones y no resuelve las discrepancias de etiquetado. Se mantiene el modelo activo sin cambios.

### Contexto de intención en el extractor

Desde la raíz, ejecutar `& $python -m agenda_nlu.context_experiment` tras la ampliación civil. Compara el extractor anterior y dos CRF que usan contexto léxico, forma de los tokens e intención. La primera variante se entrena con la intención automática del ejemplo. La segunda recibe predicciones PyTorch de familias apartadas, sin usar esas frases para ajustar el clasificador que las predice. Al evaluar se usa la misma intención predicha por INT8 en las tres variantes. Las secuencias BIO inválidas cuentan como errores y el extractor se abstiene. Los rechazos no entrenan este extractor.

La [comparación](../../../docs/ml/EVIDENCIA-CONTEXTO-ENTIDADES.json) separa la validación automática de 139 filas de los 24 diagnósticos sintéticos inéditos, diseñados para explorar referencias, horas y títulos. Son pruebas de desarrollo. El mejor resultado de interpretación completa en validación subió de 35 a 62, pero el F1 micro de entidades bajó de 0,809 a 0,803 y solo se acertó una paráfrasis completa. No se ha sustituido el modelo en uso.

### Ampliación por entidades ausentes

Ejecutar `& $python -m agenda_nlu.slot_experiment`. Se generan familias según los tipos de entidad que faltaron en el diagnóstico anterior. Una coincidencia de patrón con el paquete, el desarrollo o los diagnósticos excluye la familia completa. En la [comparación](../../../docs/ml/EVIDENCIA-AMPLIACION-ENTIDADES.json) se añadieron 296 ejemplos de 37 familias de entrenamiento. Sobre las 24 paráfrasis se pasó de 16 a 22 intenciones correctas y de 0 a 3 interpretaciones completas. Son diagnósticos adaptativos y no miden generalización independiente. En la validación automática de 139 frases, las interpretaciones completas pasaron de 35 a 41 y las intenciones correctas bajaron de 131 a 129.

### Rechazo separado del aprendizaje de entidades

Las nuevas variantes recurrentes y CRF llevan el sufijo `-r1` y no sustituyen las anteriores. `OUT_OF_SCOPE` participa en la clasificación de intención y se excluye de la pérdida BIO y del ajuste CRF. Un lote compuesto solo de rechazos deja desconectada la salida de entidades para evitar actualizaciones por el historial del optimizador.

Ejecutar `& $python -m agenda_nlu.rejection_training` para repetir la [comparación pareada](../../../docs/ml/EVIDENCIA-RECHAZO-AISLADO.json) con la arquitectura y la semilla de la referencia recurrente congelada. De 1,071 ejemplos de entrenamiento, 98 solo entrenan el rechazo y 973 aportan etiquetas BIO. El híbrido pasó de 106 a 105 aciertos de intención y mantuvo 41 interpretaciones completas entre 139 ejemplos de validación automática. La comprobación ONNX se limita a tres ejemplos con lote de tamaño uno. Una nueva ejecución de `recurrent_refinement` guarda los resultados con sufijo `-R1` para preservar la comparación histórica. Ninguno de estos comandos activa el candidato.
