# AgendaNLU del PR 60 · Integración desde `5edcabe`

Trabajo local en `codex/integracion-nlu`. **Desarrollo parcial** con ejemplos ficticios. El mejor resultado conjunto observado corresponde a `experimental-clock-int8` de `3b03aa7`, que conserva las reglas de `literal-bio-es-v2` y cambia la extracción de creación. La referencia anterior permanece accesible como `experimental-integral-int8`. Se conservan los pesos, los datos originales y el comportamiento predeterminado. Sin congelación, cambios remotos, ejecución en AWS, datos personales ni activación.

## Qué se conserva y por qué

El propietario aprobó el [inventario para anotación y entrenamiento](DECISION-CATALOGO-ANOTACION-ENTRENAMIENTO.json) en `6205fe3`. Se comprueban 28 intenciones, 38 entidades y la huella canónica de la versión 0.2.0-candidate. Esta decisión deja pendientes las ambigüedades de anotación, los umbrales, las operaciones de producto y la publicación.

Se reutilizaron la [comparación de arquitecturas](COLOQUIAL-PR60.md) y los [ciclos anteriores](CICLOS-MARCOS-PR60.md). En el estudio previo de BiGRU, BiLSTM y Transformer con dos valores de dropout y semillas 101, 202, 303, 404 y 505, BiGRU con 0,1 rindió mejor en el pliegue interno. Su media posterior de 20,4 marcos completos sobre 139 y la pérdida al cuantizar la salida BIO desaconsejaron sustituir el sistema. Se mantuvieron las cabezas de intención PyTorch ya entrenadas desde cero y sus exportaciones ONNX, los vocabularios ajustados en entrenamiento y los CRF verificados. Los ciclos nuevos se limitaron a entidades y reglas.

Las [huellas de los tres componentes](EVIDENCIA-INTEGRAL-V2.json) identifican el general `401e5608269a09f7`, el especialista de creación `a78c5811ecbb891f` y el secundario `75a93a16837e3ea9`. La selección de creación exige acuerdo de intención. El secundario solo interviene en respuestas de hora acotadas. Un rechazo prevalece sobre cualquier regla. Una propuesta jamás equivale a autorización.

| Panel de desarrollo | Referencia sin refinamiento | Híbrido v1 | Híbrido v2 |
|---|---:|---:|---:|
| Validación débil | 70/139 | 70/139 | 70/139 |
| Paráfrasis | 7/24 | 17/24 | 22/24 |
| Coloquial | 19/36 | 29/36 | 29/36 |
| Civil con título breve | 24/24 | 24/24 | 24/24 |
| Civil con comillas | 24/24 | 24/24 | 24/24 |

Cada acierto exige intención y conjunto exacto de etiquetas y posiciones. La [comparación pareada](EVIDENCIA-INTEGRAL-V2.json) conserva los índices previamente correctos, verifica paridad observable y controla rechazos y confusiones con mutaciones por intención. Ningún acierto previo se perdió en esos cinco paneles. Los turnos civiles completos también llegaron a 24/24 en cada grupo tras reconciliar los límites de fecha con corroboración del segundo extractor. La consulta propia admite paráfrasis es-MX. Solo se corrige una segunda referencia como lugar cuando coinciden literalmente todos los límites de un cambio de sede inequívoco.

**Límite de calidad.** La validación solo cubre cuatro intenciones. Hay 139/139 aciertos de intención y F1 micro de entidades 0,767296. Los marcos completos son 25/67 en creación, 43/43 en consulta, 2/15 en disponibilidad y 0/14 en actualización. Los paneles adaptativos y las etiquetas débiles impiden extrapolar estos resultados. [Revisión pendiente](REVISION-VALIDACION-ETIQUETAS.md) de 14 actualizaciones con referencia y título sin cobertura y nueve horas parciales. Se conservaron las 139 filas sin corregir ni descontar casos.

## Última comparación integral

El [CRF alternativo](EVIDENCIA-SISTEMA-HORA.json) se entrenó una vez en 2.221 filas de creación y otras intenciones, con 11 límites de hora corregidos. Se mantuvieron las cabezas PyTorch y ONNX. El contraste de sistemas completos ganó la fila 66 de validación, sin pérdida de aciertos previos. La comparación causal del entrenamiento histórico está bloqueada por la huella divergente descrita abajo.

Los dos extractores recortaron las cuatro horas nuevas. El [refinamiento de hora en punto](EVIDENCIA-HORA-INTEGRAL.json) exige una única hora literal detectada y evita intervenir ante negación, comillas, conectores ambiguos o conflicto con otros campos. La palabra «mañana» en «de la mañana» solo puede perder su etiqueta de fecha si hay otro día expresado antes y el solapamiento es exacto. Así se recuperaron 4/4 horas. Los cuatro borradores incompletos siguieron pidiendo aclaración.

El resultado preferido para investigación alcanzó **71/139 marcos y F1 micro de entidades 0,776025**, con 26/67 en creación. Los otros tres recuentos de validación y los otros cuatro paneles de la tabla no cambiaron. Se conservaron los rechazos controlados, la preparación civil y la paridad PyTorch/INT8. Tras `4ec4152` los dos sistemas interpretan 7/7 lotes adicionales. En «Consulta mis citas hoy; revisa si estoy libre mañana» se reconocen ambas intenciones. El backend pide aclaración sin mostrar una respuesta parcial y la lectura delegada rechaza la segunda frase antes de consultar la base de datos.

En `873ae8f` se fijó el orden de los agregados de entidades. Antes variaba al recorrer conjuntos de Python aunque coincidieran los conteos. El [informe integral de ca6cf39](EVIDENCIA-HORA-INTEGRAL.json) tiene SHA-256 `c8083c279243a1915ad8e3b6c78b31cd7ea8b6bdafc65e3e586ce456f8e5f7a8` con dos ejecuciones, PYTHONHASHSEED 101 y 505. Esas variables controlan el orden de hashing, independientemente de las cinco semillas de entrenamiento.

La [optimización 2f7b035](EVIDENCIA-COSTE-HORA.json) suprimió 56 llamadas redundantes al CRF histórico y conservó las 56 llamadas al nuevo. Las 143 respuestas anteriores y posteriores coincidieron. El tiempo mediano instrumentado de turno pasó de 7,12 a 6,69 ms en AMD64. Una ejecución secuencial que incluye conteo por huella no permite asegurar una mejora de latencia en servicio. La [comprobación Docker del nuevo candidato](EVIDENCIA-HORA-ARM64-EMULADA.json) coincidió con AMD64 INT8 antes y después de la optimización en 139 marcos, cuatro turnos de hora con sus respectivos marcos, un lote y un rechazo mixto.

## Corpus y calibración

- `0ee73f8` separa [240 cambios de límites](EVIDENCIA-REVISION-BIO.json) sobre 2.929 filas de entrenamiento y [48 paráfrasis](EVIDENCIA-INCREMENTO-ROLES.json) sobre 2.401. Las nuevas frases pertenecen a familias de entrenamiento y comprenden 16 consultas de disponibilidad y 32 modificaciones. Se preservan origen, versiones, huellas y condición de supervisión débil.
- [Cambio de límites](EVIDENCIA-CONTRASTE-BIO-V2.json) con un CRF de control aislado y otro corregido. Ambos lograron 15/139, con caída del F1 de 0,668588 a 0,624822. [Incremento de roles](EVIDENCIA-CONTRASTE-ROLES-V2.json) con los clasificadores fijos. El F1 bajó de 0,767296 a 0,764890 sin ganar marcos frente a v2. Se descartaron ambos reemplazos. Las comparaciones sobre v2 reutilizaron los decodificadores ya ajustados.
- `7644417` conserva aparte [11 correcciones de horas en punto](EVIDENCIA-REVISION-HORA.json) solo en entrenamiento. Se comprueba la ida y vuelta BIO sin solapamientos. La [reproducción del control histórico](EVIDENCIA-CONTRASTE-HORA.json) produjo la huella `c11854f8` frente a `cb434400` en el archivo original verificado. Queda bloqueada la atribución causal de cualquier diferencia a esas 11 etiquetas. El origen de la divergencia no se ha demostrado.
- [Calibración PyTorch](EVIDENCIA-CALIBRACION-INTEGRAL.json) sobre validación con SHA-256 `771756418433992eafbf8b20e0a7d3c2f815cf5adda14d0db8df5bb172486c86`. Temperatura histórica 0,5 verificada en los tres componentes, con desglose por intención y tipo de operación. En el general la NLL bajó de 0,08395 a 0,02610, Brier de 0,03053 a 0,00949 y ECE de 0,06556 a 0,02123. La confianza describe al clasificador. Falta calibrar la decisión integral con soporte suficiente.
- Diez solicitudes externas exploratorias dieron seis rechazos con los modelos combinados sin protección, ocho con reglas y diez con el intérprete completo. AUROC del general sobre validación más esas diez frases de 0,9525 con clase desconocida, 0,6662 con entropía y 0,9835 con puntuación que prioriza rechazo. En el panel adicional se rechazaron 20/20 aisladas y 20/20 mezcladas con una consulta válida. Sin umbral seleccionado ni garantía sobre entradas inéditas.

## Contexto, texto y voz

`3796076`, `2f36f84` y `d5ed2fb` acotan correcciones de hora al campo solicitado y al ámbito de la conversación. El texto propio «Consulta mis citas» puede recibir «mañana» con una revisión de un solo uso. La segunda intervención vuelve a pasar por el coordinador, inferencia y backend. El historial no reconstruye contexto. El límite fijo de la conexión local de 30 minutos puede cerrar antes que la inactividad de un diálogo renovado. El segmentador valida los cortes y preserva títulos, negaciones y un máximo de cinco pasos. Cada mutación exige revisión individual.

`eb9cc92` y `4e6dbf4` conectan adaptadores locales con identidad y autoridad inyectadas. Hay una activa por despachador, 20 pendientes globales en esa instancia y cinco por cuenta. Espera y ejecución tienen plazos separados. El ejecutor admite un reintento transitorio tras cese verificado dentro del plazo original. La fábrica local lo deshabilita por defecto. El [experimento Redis](../../experiments/ml-coordinator-redis/README.md) de `68ee9ea` compara FIFO y rotación sobre 60 trabajos por política, contexto en memoria y Redis con ventanas de 4, 8 y 16 y escritores concurrentes. Los ensayos usaron Redis 8.0.5 en WSL, socket privado y persistencia desactivada. Quedan pendientes la elección de política, exclusión global durante fallos y reinicios y conexión del coordinador real. El sondeo web de 1–5 s, historial privado por mensaje y valoración voluntaria son componentes locales. Falta el transporte autenticado, persistencia, purga efectiva, restauración y decisión de acceso técnico.

`4c30aca`, `5fa8fda`, `1eb6b43` y `b16437f` prueban voz sintética, transcripción revisable y propuestas. El coordinador debe validar la entrega antes de admitir clics. La pérdida de ejecución descarta la revisión STT o la propuesta NLU correspondiente. Las pruebas usaron PostgreSQL simulado y registraron cero escrituras de cita en los recorridos de consulta, rechazo y descarte. [Vosk español 0.42](EVIDENCIA-STT-ES-MX.json) procesó 32 WAV sintéticos es-MX de ocho frases con dos voces y dos condiciones. Se preservaron 13/13 términos críticos por combinación. WER de Sabina 0 % en ambas y de Raúl 10,15 % limpia y 10,99 % con ruido. No hay evidencia de hablantes reales, WebM/AAC o dispositivos físicos. Piper solo cuenta con un banco de pruebas de motor inyectado. Siguen pendientes la licencia de motor y voz, selección y prueba real en dispositivo.

## Paridad y rendimiento

El [perfil AMD64](EVIDENCIA-PERFIL-CPU-AMD64.json) de marcos precargados, con 139 muestras por configuración, registró p95 de 3,0069 ms FP32 a un hilo, 2,7720 ms INT8 a un hilo y 2,9881 ms INT8 a dos hilos. [Procesos separados](EVIDENCIA-PERFIL-AISLADO-AMD64.json) en `3460bcc` dieron picos RSS de 118.374.400, 103.370.752 y 104.026.112 bytes respectivamente, con iguales marcos. El dato incluye intérprete y carga. Se conserva un hilo para los ensayos locales. No mide latencia del servicio ni garantiza margen de RAM durante conmutación. El registro de `ac3ec77` comprueba huellas y simula retención y reversión sin activar nada.

`ab69828` usa Docker 28.5.1 sobre AMD64 y Python 3.12.16 ARM64 por emulación autorizada. El proceso de ONNX Runtime 1.32.0 fallaba al leer la topología del anfitrión. Se aisló esa ruta con un montaje temporal de solo lectura y CPU emulada Cortex-A72. La biblioteca avisa que no detecta las características del procesador. [Compatibilidad NLU](EVIDENCIA-NLU-ARM64-EMULADA.json) con cero discrepancias en los 139 marcos por configuración frente a FP32 AMD64 y cero cambios de intención FP16/INT8 en los tres clasificadores. Pasaron consulta, lote y dos rechazos externos. [STT emulado](EVIDENCIA-VOZ-ARM64-EMULADA.json) con tres transcripciones normalizadas exactas y 5/5 términos críticos. La imagen incluye libatomic1 para Vosk. Los contenedores de inferencia funcionan sin red, sin privilegios adicionales y con entradas de solo lectura. **ARM64 nativo sigue sin medir**.

## Reproducción local

Desde raíz en Windows 11 AMD64, Python 3.12.4, PyTorch 2.15.0+cpu, ONNX 1.23.2 y ONNX Runtime 1.32.0. Se requieren los conjuntos y checkpoints del PR bajo `ml/artifacts`, fuera de Git. Los comandos son independientes. Elegir el correspondiente al cambio y reutilizar las huellas vigentes.

```powershell
$env:PYTHONPATH='packages/agenda_nlu/src;packages/agenda_nlu/tests'
$env:PYTHONIOENCODING='utf-8'
$python='.venv/Scripts/python.exe'
& $python -m agenda_nlu.integral_evaluation
& $python -m agenda_nlu.integral_calibration
& $python -m agenda_nlu.bio_revision
& $python -m agenda_nlu.bio_comparison
& $python -c "from agenda_nlu.role_increment import prepare; prepare()"
& $python -m agenda_nlu.role_comparison
& $python -m agenda_nlu.training_clock_revision
& $python -m agenda_nlu.validation_review
& $python -m agenda_nlu.clock_challenger
& $python -m agenda_nlu.clock_integral
& $python -m agenda_nlu.arm_profile
& $python -m agenda_nlu.isolated_profile
```

`python -m agenda_nlu.clock_comparison` reconstruye el control histórico con la receta actual y registra las dos huellas. El resultado conocido es divergente. No hace falta repetir ese entrenamiento para ejecutar la evaluación integral del candidato.

La reconstrucción opcional de la imagen solo usa dependencias públicas identificadas por huella y la biblioteca Debian fijada. El laboratorio medido se construyó en dos etapas. El script agrupa las mismas dependencias en una receta para repetirlo. Se comprobó la preparación de sus 23 ruedas y el módulo srt desde el archivo verificado. Los identificadores de futuras imágenes pueden variar.

```powershell
$exp='packages/agenda_nlu/experiments'
# Para reconstruir si falta la imagen, tomar el identificador devuelto.
& $python "$exp/build_arm_lab.py"
# Imagen del ensayo local, si sigue presente.
$image='agenda-ml-arm-lab:a3251090-runtime'
& $python "$exp/docker_compat.py" $image
& $python "$exp/docker_compat.py" $image --clock
& "$exp/Measure-DockerArmVoice.ps1" -Image $image -Model "$lab/vosk-model-small-es-0.42" -ModelArchive "$lab/model.zip"
& "$exp/Measure-SyntheticStt.ps1" -Python "$lab/venv/Scripts/python.exe" -Model "$lab/vosk-model-small-es-0.42" -Voice 'Microsoft Sabina Desktop'
& "$exp/Measure-SyntheticStt.ps1" -Python "$lab/venv/Scripts/python.exe" -Model "$lab/vosk-model-small-es-0.42" -Voice 'Microsoft Raul'
```

`$lab` identifica el laboratorio aislado de Vosk en el equipo. El archivo del modelo y las distribuciones están identificados en la evidencia es-MX. No se almacena audio de prueba. La [matriz AP](../gobierno/TRAZABILIDAD-AP.md) detalla los controles efectivos. Siguen pendientes revisión selectiva, decisión de umbrales, congelación y evaluación independiente. No se leyó texto de test ni de holdout en estos ciclos. El índice de particiones se usó para impedir colisiones de familias.
