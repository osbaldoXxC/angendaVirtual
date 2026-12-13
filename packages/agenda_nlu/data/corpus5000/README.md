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

El ciclo guarda datos derivados en %LOCALAPPDATA%\AgendaVirtual\ML\weak. Regenera las entradas en una carpeta temporal y comprueba su identidad antes de reutilizar los experimentos. Si una ejecución se interrumpe, conserva los resultados y comprueba que no quede un proceso activo antes de retirar cycle.lock. Una ejecución incompleta con marca started requiere comprobar si se consumió la prueba antes de crear una nueva versión.

## Etiquetas y particiones

- Preanotación por reglas, vocabulario y votos de plantilla. Los desacuerdos son indicios de error. Se preservan las filas con contradicciones, casos negativos, incompletos y secuencias, incluidas las que exceden cinco acciones. BIO utiliza puntos de código Unicode e intervalos semiabiertos. El modelo de acción única exige además límites de palabra compatibles.
- La procedencia, familias, textos normalizados y similitud de trigramas determinan grupos conectados. Enlaces adicionales de paráfrasis o diálogo requieren regenerar una versión compatible con el conjunto reservado. Los datos carecen de identidades de hablante y puede haber paráfrasis semánticas sin identificar.
- Partición experimental de 3.489 ejemplos de entrenamiento, 499 de validación, 510 de prueba y 502 reservados en holdout-v1.txt. La selección de modelos y calibración usan validación. El conjunto de prueba automático de una acción contiene 311 filas de solo 8 intenciones.
- El entrenamiento de desarrollo admite etiquetas débiles incluso si se priorizan para revisión. La ampliación de 114 ejemplos sintéticos exclusivamente de entrenamiento aporta ejemplos de las 8 intenciones y 12 entidades ausentes hasta cubrir 28 y 38. La presencia de una clase no garantiza diversidad, aprendizaje o permisos.
- Se comparan modelos clásicos, BiGRU y BiLSTM inicializados desde cero. El informe de la variante ampliada compara validación y cuantización de capas de salida. Las comprobaciones ONNX solo cubren lote unitario sin relleno en CPU. Véanse [resultados](../../../../docs/ml/EVIDENCIA-ENTRENAMIENTO-DEBIL.json) y [paridad](../../../../docs/ml/EVIDENCIA-ONNX-LOCAL.json).

## Revisión selectiva

El formulario privado de la carpeta ML contiene la clave local. Consérvalo en el equipo del titular. Su firma demuestra acceso a esa copia. El titular revisa hasta 80 casos de entrenamiento priorizados por conflicto, riesgo o incertidumbre y una muestra fija de 48 ejemplos ciegos, sin preanotaciones visibles. Los avances se pueden aprobar parcialmente. Las etiquetas automáticas permanecen identificadas por procedencia.

Guarda las decisiones firmadas Agenda-ML-selectiva*.json en Descargas. El siguiente ciclo verifica versión, firma, texto, vínculos de acción y ámbito. Las decisiones contradictorias quedan apartadas hasta resolverlas. Las correcciones individuales compatibles generan automáticamente una nueva variante en owner-fits. Los casos de diálogo y la referencia ciega quedan en archivos independientes. Las correcciones nunca cambian validación o prueba. La revisión completa del corpus no es un requisito.

La vista previa local separa hasta cinco instrucciones explícitas. El modelo neuronal predice una acción por segmento. La transcripción debe ratificarse antes de interpretarse. Faltan evaluación humana independiente selectiva, cobertura multiacción, pruebas de audio real, TTS y validación en el entorno objetivo. No hay promoción automática. Cualquier operación exige permisos y comprobaciones del backend y las confirmaciones correspondientes.
