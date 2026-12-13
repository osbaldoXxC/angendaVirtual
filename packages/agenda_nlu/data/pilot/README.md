# Piloto de Agenda Virtual

El archivo JSONL original contiene 500 frases ficticias en 20 grupos. La revisión inicial comunicada por el usuario y la comprobación automática no sustituyen dos anotaciones humanas independientes. El catálogo y la guía siguen pendientes de validación de producto. Doble revisión, consenso y habilitación del entrenamiento son pasos distintos.

## Trabajo de cada revisor

Abre una copia independiente del formulario local. Usa un seudónimo individual y conserva por separado las descargas. No consultes la anotación de la otra persona. El navegador trabaja en memoria. Pulsa **Registrar revisión y avanzar** por cada frase y **Descargar avance** antes de cerrar. Para continuar, abre tu propio archivo JSONL desde **Abrir mi avance**. El código de revisor y la referencia local no autentican la identidad.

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
python -m agenda_nlu.pilot_cli status --review primera.jsonl
python -m agenda_nlu.pilot_cli bio --review primera.jsonl --output primera-bio.jsonl
python -m agenda_nlu.pilot_cli compare --review primera.jsonl --review segunda.jsonl --output diferencias.json
```

Usa rutas privadas fuera de Git para las revisiones y los resultados. Los comandos exigen un archivo de salida nuevo. La comparación requiere cobertura completa, huellas del texto y guía coincidentes y dos identificadores distintos. Mide coincidencia exacta de las secuencias de intenciones, kappa y F1 de entidades, sin inventar umbrales. Los indicadores especiales se comparan aparte. BIO usa puntos de código Unicode, intervalos [inicio, fin) y caracteres no blancos; el tokenizador de entrenamiento vuelve a alinear los spans con sus propios tokens.

## Ampliación y consenso

Añade lotes externos con los mismos cuatro campos del original, IDs nuevos y estado pending_human_review. Repite `--batch ruta.jsonl` para cada lote en orden. Usa `--new-only` con form, bio o compare para trabajar exclusivamente con el último lote después de comprobar duplicados contra los anteriores. La meta total es 5.000. Prioriza las intenciones sin ejemplos verificados y controla los casos críticos sin deducir cobertura de los nombres de grupo. No mezcles guías, ni uses el conjunto reservado para decidir qué generar.

La función `prepare_adjudicated` requiere cada decisión final con id, intents, flags, entities, template_family, speaker, version, rationale, discussion_reference y dos ratifications con reviewer_id, recorded_at y evidence_reference. Los dos revisores originales deben ratificar cada resultado. El sistema externo debe verificar identidad, independencia, procedencia, consentimiento, versión y evidencias. El reparto conserva grupos conectados de hablante, familia y texto, solicita pesos y semilla explícitos y admite una reserva congelada. La verificación estructural no aprueba el entrenamiento.

La decisión registrada en docs/gobierno/DECISIONES.md, línea 339, menciona a Ari y Alex. El resumen vigente mantiene pendiente la designación. Aún faltan la comprobación de disponibilidad e independencia, anotaciones trazables, ratificación, catálogo y protocolo experimental aprobados. No hay resultados de entrenamiento del piloto.
