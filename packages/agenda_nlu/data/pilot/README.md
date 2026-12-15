# Piloto de Agenda Virtual

El archivo JSONL original contiene 500 frases ficticias en 20 grupos. El propietario del proyecto es el único revisor humano autorizado para ML01–ML10, incluido el piloto y sus ampliaciones. La revisión inicial autoriza las frases como base del piloto. El entrenamiento automático utiliza etiquetas débiles trazables sin exigir una anotación humana de cada frase.

## Flujo vigente

El [conjunto de 5.000 frases](../corpus5000/README.md) conserva el piloto intacto. La revisión selectiva se realiza mediante `agenda_nlu.selective_cli`. El formulario de 500 y sus firmas se conservan para importar o verificar avances anteriores compatibles. No son requisitos de entrenamiento.

## Consulta de avances históricos

Abre tu formulario privado. El revisor está fijado al titular. El navegador trabaja en memoria. Pulsa **Registrar revisión y avanzar** por cada frase y **Descargar avance** antes de cerrar. Para continuar, abre tu propio archivo JSONL desde **Abrir mi avance**. El avance es un borrador. Solo al completar el lote y pulsar **Aprobar mis etiquetas y continuar** se genera una aprobación para esa versión exacta. Guárdala en Descargas. Mantén privados tanto el formulario personalizado como su clave local. La firma acredita acceso a esa copia, no comprueba por sí sola quién usa el equipo.

1. Añade cada acción en orden, incluso si se repite. Las acciones coordinadas no se reducen a la primera. Marca una autocorrección cuando la persona sustituya un dato. Evita crear una operación adicional por una corrección.
2. Marca los fragmentos exactos del original. Conserva acentos, números y signos internos. Separa las menciones de varios responsables. Omite espacios exteriores y etiquetas superpuestas. No infieras año, hora, modalidad, permiso o responsable ausentes.
3. Marca negación, ambigüedad, datos incompletos, autocorrección o fuera de alcance según corresponda. Una acción negada conserva la intención lingüística y la marca de negación, sin autorización para ejecutarla. Usa OUT_OF_SCOPE cuando no corresponda a ninguna operación admitida. El grupo de escenario no determina la etiqueta.
4. Para múltiples instrucciones conserva los fragmentos sobre la frase completa. Los casos especiales requieren evaluación separada. No conviertas una secuencia en una clase única del modelo ni descartes las instrucciones adicionales.

## Comandos locales

Desde la raíz del repositorio, en PowerShell con Python 3.12 y el entorno elegido activo:

```powershell
$env:PYTHONPATH = 'packages/agenda_nlu/src'
python -m agenda_nlu.owner_approval form "$env:LOCALAPPDATA\AgendaVirtual\ML\Revision-ML02.html"
python -m agenda_nlu.owner_approval inbox "$HOME\Downloads"
python -m agenda_nlu.pilot_cli status
python -m agenda_nlu.pilot_cli status --review mi-revision.jsonl
python -m agenda_nlu.pilot_cli bio --review mi-revision.jsonl --output mi-revision-bio.jsonl
```

Conserva el archivo descargado fuera de Git. Los comandos exigen una ruta de salida nueva. El informe indica si el lote está completamente anotado y muestra las intenciones observadas. BIO usa puntos de código Unicode, intervalos [inicio, fin) y caracteres no blancos; el tokenizador de entrenamiento vuelve a alinear los spans con sus propios tokens.
