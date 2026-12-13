---
name: ml-reproducibility
description: Entrena y evalúa AgendaNLU desde cero con reproducibilidad y datos ficticios.
---
# ml-reproducibility

Consulta `docs/vigente/04-ML-VOZ-Y-CONTEXTO.md` y ficha activa. AgendaNLU desde cero en PyTorch (sin LLM/API comercial ni pesos preentrenados); catálogo autorizado antes de `ML02`, revisión del usuario del 100% de los ejemplos, piloto 500, corpus inicial 5,000 ficticio, splits agrupados sin fuga holdout, vocabulario ajustado solo en train y cinco semillas fijadas antes de experimentar. Compara baseline, modelos y exportación ONNX/ARM64 con métricas reales por intención/entidad/operación/riesgo; experimentos locales sintéticos autorizados sin etiquetas pendientes; no subir artefactos ni publicar sin autorización independiente.

El propietario es único revisor humano. Las 500 frases son candidatas aprobadas, no etiquetas aprobadas. Tras aprobar corpus, continuar ampliación a 5.000 y entrenamiento, evaluación, calibración, optimización e integración local; nuevas etiquetas requieren revisión y aprobación, preservar separación de splits y holdout. La autorización no incluye publicación ni despliegue.
