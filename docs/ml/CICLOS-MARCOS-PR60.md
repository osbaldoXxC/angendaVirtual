# AgendaNLU · Continuación local del PR 60

Base `47874928c29d7b3d544ae6d128c32002c24cffd1`. Código de diálogo y alcance `ee0e29e`, entrenamiento y evaluación `753ed648b0d60b9e7fc3c064b4cdc7938d2d4f81` en `codex/integracion-nlu`. Experimentos de desarrollo con frases ficticias y supervisión débil. No hay activación, envío de pesos, promoción, despliegue ni modificación del PR remoto.

## Datos y reproducción

El corpus de 5,000 frases solo se consulta para verificar integridad y evitar colisiones. El punto de partida entrenable es el último JSONL de desarrollo del PR con 2,221 filas de entrenamiento y 139 de validación. Se recuperan los bytes LF del checkout de Windows solo si coinciden con la huella completa de origen. El CRF, los pesos PyTorch, el vocabulario y el grafo INT8 del especialista previo se cargan con verificación de huellas. Las nuevas cabezas se ajustan desde cero al cambiar el vocabulario y se reutilizan los checkpoints verificados al reanudar.

| Etapa acumulativa | Correcciones débiles | Altas de entrenamiento | Filas train | Prefijo SHA-256 del conjunto |
|---|---:|---:|---:|---|
| Títulos, referencias y horarios | 1 | 28 | 2,249 | 53b1a8c1d214496b |
| Diálogo y rechazo | 0 | 48 | 2,297 | fcc3354e6180fe0d |
| Títulos y respuestas breves | 9 | 48 | 2,345 | 44fc2470c7503b03 |
| Solicitudes externas | 0 | 32 | 2,377 | 6c1fa08e73f0c59f |
| Disponibilidad | 5 | 24 | 2,401 | c4f0bd1ea8ec7141 |

Cada reparación identifica regla, versión y huella previa. Las familias sintéticas comparten grupo y se excluyen al colisionar. Las filas humanas y de validación permanecen intactas. SHA-256 de validación `771756418433992eafbf8b20e0a7d3c2f815cf5adda14d0db8df5bb172486c86`. No se puntuaron ni se usaron para ajuste test o holdout. El vocabulario y el IDF se ajustan en train, la temperatura en validación. Los rechazos no aportan etiquetas al CRF.

Desde la raíz en Windows x64, Python 3.12.4 y entorno aislado con las versiones de `packages/agenda_nlu/requirements-cpu-win-py312.txt`. Los pesos y los conjuntos derivados se mantienen fuera de Git en `ml/artifacts/frame-cycles/`.

```powershell
$env:PYTHONPATH = 'packages/agenda_nlu/src;packages/agenda_nlu/tests'
$env:PYTHONUTF8 = '1'
$python = '.venv/Scripts/python.exe'
& $python -m agenda_nlu.frame_cycle
& $python -m agenda_nlu.frame_evaluation
& $python -m agenda_nlu.frame_specialist
```

Se utilizaron CPU, un hilo PyTorch y las semillas preexistentes 101, 202, 303, 404 y 505. La referencia de cada ciclo usa 505. El promedio de pesos usa las cinco cabezas ajustadas sobre el mismo vocabulario. Se comparan CRF clásico, contextual y de títulos breves. El [informe por ciclo](EVIDENCIA-CICLOS-MARCOS.json) conserva configuración, orden de datos por huella, métricas individuales, media, desviación poblacional, grafos, cambios de intención y desgloses por entidad, intención, operación y errores de riesgo. La variabilidad individual corresponde al CRF clásico de cada ciclo. La comparación con [el especialista del PR](EVIDENCIA-MARCOS-ESPECIALISTA.json) exige acuerdo en creación y conserva el marco completo del especialista. Solo se comparan candidatos locales.

## Resultados locales

Comparación sobre las mismas 139 filas. El PR de referencia es el especialista de títulos breves, sin afirmar que fuera un modelo de producción. La referencia clásica y las variantes de disponibilidad usan las 2,401 filas finales. La comparación con el PR incorpora tanto el cambio de datos como el de extractor.

| Variante | Intención correcta | Interpretación completa | F1 micro de entidades |
|---|---:|---:|---:|
| PR 60, títulos breves | 135 | 25 | 0.7117 |
| TF-IDF y regresión logística con CRF clásico | 104 | 31 | 0.7565 |
| Disponibilidad, promedio INT8 y CRF contextual | 139 | 60 | 0.7287 |
| Misma variante con especialista de creación del PR | 139 | 70 | 0.7673 |

El último renglón corresponde a `availability/mean`, clasificador `subword-401e5608269a09f7` y especialista de creación `subword-a78c5811ecbb891f`. La media individual de intención en las cinco semillas del último ciclo fue 136.6 con desviación poblacional 2.245. Los 139 aciertos del promedio de pesos corresponden al modelo combinado. El grafo de la cabeza pasó de 2,392,385 bytes en FP32 a 598,997 en INT8, sin cambios en los marcos de validación ni en los diagnósticos medidos. No incluye el coste del vocabulario, de los CRF o del especialista.

La combinación acertó 25/67 creaciones, 43/43 consultas, 2/15 consultas de disponibilidad y 0/14 actualizaciones completas. Recuperó 9/15 menciones de disponibilidad frente a 0/15 del PR. Conservó 24/24 creaciones civiles breves. En las otras 24 paráfrasis pasó de 8 a 7 interpretaciones completas y el F1 bajó de 0.6602 a 0.6346. Dos consultas fueron clasificadas como reprogramación y creación. Al reproducirlas con el intérprete, ambas pidieron aclaración sin devolver candidatos. Ningún promedio compensa esos errores para una promoción.

El modelo combinado rechazó por sí mismo 19/20 peticiones externas frente a 15/20 del PR. El intérprete con las protecciones actualizadas rechazó 20/20 aisladas y 20/20 mezcladas con una consulta válida, sin pasos parciales. No demuestra rechazo universal. Pasaron 6/6 casos de lotes, incluidos tamaños de dos a cinco, una dependencia ambigua y el exceso de cinco. Pasaron 5/5 controles temporales frente a 4/5 con los pesos del PR. Son pruebas con un borrador ficticio preparado por el servidor, una hora explícita, respuesta ambigua, revisión desactualizada, expiración y sesión distinta. No prueban autorización ni persistencia del backend.

## Verificación diferencial

Terra implementó las familias de datos, la preparación del diálogo y la variante INT8. Sol 2 reprodujo y corrigió referencias entre comillas, rechazo de lotes, solicitudes externas y una lista de entidades compartida entre filas en una prueba. Las cuatro huellas anteriores se conservaron al aislar la copia de cada fila. Luna revisó y verificó. No se midieron tokens por modelo.

Pruebas locales agregadas por caso único, 69 de Luna y 22 de alcance de Sol, todas PASS tras las correcciones. Con las variables anteriores se empleó `& $python -m unittest` con los módulos siguientes, agrupando los reintentos por prueba afectada.

```text
test_frame_cycle test_frame_data test_frame_dialogue test_frame_quantization
test_frame_reply test_frame_specialist test_frame_availability test_batch_quoted_reference
test_dialogue_turn test_experimental_cli test_text_turn test_context_entities
test_subword_intents test_short_civil_cycle test_scope_policy
```

Tres pruebas opcionales se ejecutaron con `AGENDA_SYNTHETIC_TEXT_MODEL=1` y una copia temporal de los modelos de `ml/artifacts/weak` bajo `LOCALAPPDATA/AgendaVirtual/ML/weak`. Para el BiGRU histórico `curated-7cce87f1527a96d4` la copia de `metadata.json` necesitó CRLF para coincidir con el SHA-256 del manifiesto `71ae863e4f9e77fee305cc680ccdbf30625e8dfbe798cef9aa3ff86c2c4d830e`. La incompatibilidad de saltos de línea del checkout histórico sigue presente. Se preservaron fuentes y manifiestos. Compilación local y control de espacios Git PASS. El proyecto no configura lint, formato, tipos ni cobertura para Python. No se ejecutaron CI remota ni la suite global JS/TS. G05 permanece parcial.

## Límites y decisiones

La validación débil cubre creación, consulta, disponibilidad y actualización. Algunas etiquetas son incompletas. En las 14 actualizaciones solo se anotó la fecha, aunque se mencionan títulos y referencias. No se borraron predicciones ni se modificó la validación para conseguir coincidencias. Los diagnósticos de desarrollo son adaptativos y no prueban generalización independiente. Un acierto completo exige intención y todos los límites y tipos de entidad exactos. La concordancia con estas etiquetas no certifica que una operación de agenda sea válida.

En el primer promedio, el primer INT8 por canal y la alternativa por tensor cambiaron una intención. El INT8 por tensor con rango reducido conservó las 139 predicciones sin cambiar los controles de carga. El informe conserva los fallos. El rechazo se mide tanto en el modelo como en el turno protegido. Los controles del servidor, la autorización y las confirmaciones siguen siendo obligatorios.

La revisión independiente del propietario, la aprobación de umbrales, la evaluación de test y holdout, ARM64, los recursos bajo carga y los controles de publicación quedan pendientes. No se infiere rendimiento productivo desde Windows. G09 y G10 permanecen abiertos. El siguiente trabajo de calidad es revisar las discrepancias de referencias y horas antes de interpretar estas métricas como calidad de producto.
