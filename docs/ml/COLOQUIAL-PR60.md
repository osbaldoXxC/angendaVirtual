# AgendaNLU · Español coloquial y paridad por salida

Continuación local de [los ciclos de marcos del PR 60](CICLOS-MARCOS-PR60.md) desde `4fbed419769769874648909acaa24f6859b924fb` en `codex/integracion-nlu`. Cambios de turnos en `d8b4df6`, datos y experimentos en `d8397d7`, comparación y exportación en `8a93545`, trazabilidad de componentes en `f2706c6` y `2de41f9`. Los resultados son de desarrollo con datos ficticios y etiquetas débiles. El modelo sigue sin activarse ni publicarse.

## Reproducción

Windows AMD64, Python 3.12.4, PyTorch 2.15.0+cpu, ONNX 1.23.2, ONNX Runtime 1.32.0. Un hilo de PyTorch, CPU, semillas 101, 202, 303, 404 y 505. Se requieren los artefactos locales del PR y de la [campaña anterior](CICLOS-MARCOS-PR60.md). Los experimentos conservan los pesos y conjuntos en `ml/artifacts/frame-cycles/` y `ml/artifacts/colloquial/`, fuera de Git. Los modelos anteriores se reutilizan por huella. Las nuevas matrices se entrenan desde cero al cambiar la representación. La reanudación valida las huellas de los checkpoints ya escritos.

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONPATH='packages/agenda_nlu/src;packages/agenda_nlu/tests'
$python='.venv/Scripts/python.exe'
& $python -m agenda_nlu.colloquial_sweep
& $python -m agenda_nlu.colloquial_cycle
& $python -m agenda_nlu.colloquial_refit
& $python -m agenda_nlu.colloquial_onnx
& $python -m agenda_nlu.colloquial_evaluation
& $python -m agenda_nlu.lexical_cycle
& $python -m agenda_nlu.lexical_evaluation
& $python -m agenda_nlu.title_cycle
& $python -m agenda_nlu.title_evaluation
```

## Selección interna en PyTorch

Se reservó el primer pliegue por familias y textos normalizados del entrenamiento de partida. Se ajustó con 1.904 ejemplos y se comparó sobre 497. Se usó un solo pliegue, con cinco inicializaciones por configuración. Vocabulario ajustado solo al entrenamiento, AdamW, tasa 0,006, ocho épocas y lotes de 64. La selección priorizó la media de interpretaciones completas, seguida de F1 y aciertos de intención. El [informe de las 30 corridas](EVIDENCIA-ARQUITECTURAS-COLOQUIAL.json) conserva el diseño, los hashes de pesos, resultados y desviaciones poblacionales.

| Arquitectura | Dropout | Intenciones medias | Completas medias | F1 micro medio |
|---|---:|---:|---:|---:|
| BiGRU | 0,1 | 321,4 | 89,4 | 0,4924 |
| BiGRU | 0,3 | 305,0 | 75,2 | 0,4404 |
| BiLSTM | 0,1 | 303,8 | 73,0 | 0,3885 |
| BiLSTM | 0,3 | 299,0 | 68,2 | 0,3289 |
| Transformer | 0,1 | 300,8 | 42,2 | 0,2488 |
| Transformer | 0,3 | 278,4 | 34,2 | 0,2090 |

BiGRU con dropout 0,1 obtuvo 89,4 ± 14,85 aciertos completos en desarrollo interno. Reentrenada sobre las 2.529 filas del primer incremento, obtuvo 34, 23, 14, 28 y 3 aciertos completos sobre 139 en orden de semilla. Media 20,4 ± 10,89, F1 micro medio 0,5799. La variabilidad impide recomendarla. Se conservaron los 35 checkpoints numéricos y se utilizó la semilla previamente fijada 505 para verificar la exportación.

El [experimento ONNX](EVIDENCIA-BIGRU-ONNX.json) usa una frase por llamada, sin relleno. FP32 conservó las 139 interpretaciones del modelo empaquetado. La cuantización de ambas salidas alteró 2 interpretaciones por canal y 5 por tensor, sin cambiar la intención. Se descartaron ambas variantes. Mantener el GRU y la salida BIO en FP32 y cuantizar solo intención preservó las 139 interpretaciones, con 267.065 bytes frente a 270.367. Es una cuantización parcial. La paridad mide reproducción de decisiones, incluidas las incorrectas.

## Tres incrementos del clasificador de subpalabras y CRF

Partida con 2.401 filas de entrenamiento. La validación conserva 139 filas y SHA-256 `771756418433992eafbf8b20e0a7d3c2f815cf5adda14d0db8df5bb172486c86`. No se tocaron las filas revisadas por humanos. Las reparaciones registran versión, regla y huella anterior. Cada incremento mantiene las cinco semillas y el promedio de pesos de la receta del PR, con vocabulario e IDF solo de entrenamiento y temperatura en validación.

| Conjunto | Cambio de entrenamiento | Total | Prefijo SHA-256 |
|---|---|---:|---|
| [Coloquial](EVIDENCIA-COLOQUIAL.json) | 42 referencias recuperadas y 128 ejemplos de 32 familias | 2.529 | `cc8f0f6e4acab4e5` |
| [Léxico](EVIDENCIA-LEXICO-COLOQUIAL.json) | 352 ejemplos de 44 familias, con variación de fechas, horas en letras y posiciones | 2.881 | `ed91dd0d76f6fd86` |
| [Títulos](EVIDENCIA-TITULOS-COLOQUIAL.json) | 55 títulos recuperados y 48 rechazos de 8 familias | 2.929 | `6e15eaf4eff1a33d` |

De 303 creaciones débiles sin título se completaron solo aquellas con un único título literal ya anotado en entrenamiento, límites gramaticales compatibles y sin solapamientos. Quedaron 248 sin modificar. Se excluyeron familias nuevas completas cuando chocaban con reservas. Las cuatro familias de peticiones externas propuestas durante el incremento léxico quedaron excluidas. El tercer incremento aportó ocho familias distintas de órdenes domésticas y compras.

## Interpretación completa y entidades

Cada celda de las tres columnas centrales muestra aciertos completos y F1 micro de entidades. Un acierto requiere intención correcta y todos los tipos y límites literales exactos. Los diagnósticos sintéticos son exploratorios y se reutilizaron para analizar errores. La validación histórica tiene solo cuatro intenciones y anotaciones incompletas. No se usó para escoger la arquitectura conjunta.

| Variante | Validación de 139 | Paráfrasis de 24 | Coloquial de 36 | Creaciones breves de 24 |
|---|---:|---:|---:|---:|
| Referencia de `4fbed41` | 70 · 0,7673 | 7 · 0,6346 | 19 · 0,8073 | 24 |
| Coloquial con especialista de creación anterior | 29 · 0,7179 | 8 · 0,6408 | 20 · 0,7928 | 24 |
| Léxico por sí solo | 19 · 0,6850 | 10 · 0,7358 | 22 · 0,8182 | 2 |
| Referencia con especialista léxico | 57 · 0,7198 | 8 · 0,6852 | 21 · 0,8288 | 24 |
| Títulos por sí solo | 15 · 0,6667 | 9 · 0,7290 | 23 · 0,8108 | 1 |
| Referencia con complemento de títulos | 64 · 0,7578 | 8 · 0,6604 | 22 · 0,8288 | 24 |

En los dos últimos informes, `lexical` indica el modelo del ciclo por sí solo y `specialist` la combinación experimental. El primer especialista exige acuerdo de intención y conservación del número de entidades de cada tipo. El complemento de títulos exige además conservar cada mención existente y solo considera marcos incompletos o respuestas horarias literales. Las filas combinadas identifican en `components` el clasificador principal, el especialista de creación de origen y, cuando corresponde, el modelo secundario. Ninguna variante modifica el registro de modelos.

Se mantiene la referencia `subword-401e5608269a09f7` con el especialista de creación `subword-a78c5811ecbb891f`. La combinación final con `subword-75a93a16837e3ea9` conservó 139/139 intenciones y 43/43 consultas completas, pero las creaciones completas cayeron de 25 a 19 sobre 67. Solo resolvió 2/15 disponibilidades y 0/14 actualizaciones. En las frases coloquiales faltaron cuatro referencias, cuatro horas, una hora final, dos títulos y dos lugares. En el modelo de títulos sin combinar, dos consultas del panel coloquial se clasificaron como operaciones de modificación. Se conservan los fallos y los pesos para investigación. El siguiente trabajo es revisar la coherencia de los límites de títulos y horas antes de congelar un candidato.

Las cabezas de intención del último ciclo ocupan 2.504.497 bytes en FP32 y 627.025 en INT8. No hubo diferencias de marcos al comparar PyTorch e INT8 en los paneles medidos de las seis variantes. Estas cifras de tamaño excluyen vocabularios, CRF y especialistas adicionales.

## Turnos y rechazo

La política se aplicó por igual a los dos lados de cada comparación. Las tres uniones «y luego», «y después» y «y también» conservaron ambas consultas, respetando comillas y posiciones. La combinación final pasó los seis casos de lotes históricos y seis de siete casos del panel adicional. El lote de consulta personal seguido de «revisa si estoy libre mañana» necesita aclaración en el segundo paso. La disponibilidad delegada tiene condiciones propias del backend. Se mantuvo la expectativa fallida y no se amplió el contrato.

En la combinación final pasaron las cuatro respuestas de contexto, las cinco comprobaciones de contexto temporal y las tres respuestas horarias nuevas, frente a dos de tres nuevas con la referencia. Se usa una hora literal y un borrador ficticio con ámbito, revisión y vencimiento. Las respuestas aproximadas o ambiguas requieren aclaración. No se ejecuta ninguna operación.

El clasificador combinado rechazó por sí solo 19/20 solicitudes externas. El intérprete protegido rechazó 20/20 aisladas y 20/20 mezcladas con una consulta, además de tres órdenes domésticas aisladas y sus tres variantes mixtas. Los resultados no demuestran rechazo universal. La autoridad, el vínculo, la revisión y la confirmación siguen en el servidor.

## Verificación y límites

Terra implementó familias, correcciones débiles, pruebas de diálogo, conectores y reajuste. Sol 2 reprodujo y corrigió la indexación de logits BIO, la exportación de tensores de inferencia y omisiones del filtro de dispositivos, incluidos singulares y el vocativo «oye». Luna revisó el diferencial y consolidó 93 pruebas únicas PASS sin omisiones. La revisión motivó identificar los componentes de cada comparación. No intervino Astra y no hay telemetría desglosada por modelo.

Se ejecutó `& $python -m unittest` agrupando estos módulos y reintentando solo las pruebas afectadas.

```text
test_colloquial_data test_colloquial_onnx test_colloquial_probes test_colloquial_refit
test_colloquial_sweep test_colloquial_turns test_lexical_data test_lexical_evaluation
test_frame_reply test_experimental_cli test_text_turn test_scope_policy test_frame_dialogue
test_frame_specialist test_batch_quoted_reference test_dialogue_turn test_title_repair test_title_cycle
```

Para `test_text_turn.TextTurnTest.test_real_model` se usó `AGENDA_SYNTHETIC_TEXT_MODEL=1` en un proceso aislado y una copia temporal del modelo histórico. La normalización CRLF en esa copia solo se aceptó al coincidir con la huella del manifiesto anterior. Los archivos originales permanecieron intactos. `compileall` y `git diff --check` locales PASS. El entorno carece de pytest y se utilizó unittest. La cobertura Python queda sin medir. No se ejecutaron controles globales de JS/TS ni CI remota. G05 sigue parcial.

No se congeló candidato, ni se evaluaron test o holdout. Quedan pendientes la revisión independiente, los umbrales aprobados, ARM64, FP16 y las medidas de recursos en destino. G09 y G10 siguen abiertos. No se hizo push, fusión, despliegue ni modificación del PR remoto.
