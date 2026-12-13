# Piloto de Agenda Virtual

El archivo JSONL original contiene 500 frases ficticias en 20 grupos. El usuario es el único revisor humano del piloto y de las ampliaciones. La revisión inicial autoriza las frases como base del piloto. Para preparar el conjunto etiquetado se usa una sola anotación del usuario por ejemplo.

## Cómo revisar las frases

Abre el formulario local. Usa el mismo código durante toda tu revisión. El navegador trabaja en memoria. Pulsa **Registrar revisión y avanzar** por cada frase y **Descargar avance** antes de cerrar. Para continuar, abre tu propio archivo JSONL desde **Abrir mi avance**. El código de revisor y la referencia local no autentican la identidad.

1. Añade cada acción en orden, incluso si se repite. Las acciones coordinadas no se reducen a la primera. Marca una autocorrección cuando la persona sustituya un dato. Evita crear una operación adicional por una corrección.
2. Marca los fragmentos exactos del original. Conserva acentos, números y signos internos. Separa las menciones de varios responsables. Omite espacios exteriores y etiquetas superpuestas. No infieras año, hora, modalidad, permiso o responsable ausentes.
3. Marca negación, ambigüedad, datos incompletos, autocorrección o fuera de alcance según corresponda. Una acción negada conserva la intención lingüística y la marca de negación, sin autorización para ejecutarla. Usa OUT_OF_SCOPE cuando no corresponda a ninguna operación admitida. El grupo de escenario no determina la etiqueta.
4. Para múltiples instrucciones conserva los fragmentos sobre la frase completa. Los casos especiales requieren evaluación separada. No conviertas una secuencia en una clase única del modelo ni descartes las instrucciones adicionales.

## Comandos locales

Desde la raíz del repositorio, en PowerShell con Python 3.12 y el entorno elegido activo:

```powershell
$env:PYTHONPATH = 'packages/agenda_nlu/src'
python -m agenda_nlu.pilot_cli form --output Revision-ML02.html
python -m agenda_nlu.pilot_cli status
python -m agenda_nlu.pilot_cli status --review mi-revision.jsonl
python -m agenda_nlu.pilot_cli bio --review mi-revision.jsonl --output mi-revision-bio.jsonl
```

Conserva el archivo descargado fuera de Git. Los comandos exigen una ruta de salida nueva. El informe indica si el lote está completamente anotado y muestra las intenciones observadas. El comando opcional de comparación solo sirve para consultar anotaciones históricas. BIO usa puntos de código Unicode, intervalos [inicio, fin) y caracteres no blancos; el tokenizador de entrenamiento vuelve a alinear los spans con sus propios tokens.

## Ampliación y preparación

Añade lotes externos con los mismos cuatro campos del original, IDs nuevos y estado pending_human_review. Repite `--batch ruta.jsonl` para cada lote en orden. Usa `--new-only` con form o bio para trabajar exclusivamente con el último lote después de comprobar duplicados contra los anteriores. La meta total es 5.000. Prioriza las intenciones sin ejemplos verificados y controla los casos críticos sin deducir cobertura de los nombres de grupo. No mezcles guías, ni uses el conjunto reservado para decidir qué generar.

La función `prepare_reviewed` recibe una sola revisión validada por `read_review`, los grupos de plantilla y hablante por ID y la configuración de particiones. El sistema verifica la procedencia de la revisión del titular con `verify_evidence`. No se pide una segunda firma ni consenso. El reparto conserva grupos conectados de hablante, familia y texto, solicita pesos y semilla explícitos y admite una reserva congelada. La verificación estructural no aprueba el entrenamiento.
