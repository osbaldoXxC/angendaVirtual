---
name: ml-reproducibility
description: Entrena NLU desde cero con reproducibilidad y datos no sensibles.
---
# ml-reproducibility

Lee contrato/dataset/entrenamiento/evaluación. Valida offsets, BIO, split por grupo, vocab train, pesos aleatorios. Compara baseline y modelos con semillas/hash; no fuga holdout. Reporta métricas reales y limitaciones, export/paridad, gate y rollback. Si etiquetas ambiguas pregunta.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/04-ML-VOZ-Y-CONTEXTO.md` y ficha activa. Catálogo autorizado antes de ML02, dos humanos y piloto 500, corpus 5000, splits agrupados, cinco semillas fijadas, fit solo train, comparar baseline/3 modelos/tokenización/precisión numérica. No inventar umbrales ni entrenar sin autorización.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
