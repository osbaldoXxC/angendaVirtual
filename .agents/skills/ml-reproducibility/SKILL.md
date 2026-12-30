---
name: ml-reproducibility
description: Entrena y evalúa AgendaNLU desde cero con reproducibilidad y datos ficticios.
---
# ml-reproducibility

Consulta `docs/vigente/04-ML-VOZ-Y-CONTEXTO.md` y la ficha activa. AgendaNLU desde cero en PyTorch, sin LLM/API comercial ni pesos preentrenados. Supervisión débil autorizada para entrenamiento: registrar origen, método y versión, nunca afirmar revisión humana. El propietario revisa casos ambiguos, críticos o de baja confianza y evaluación independiente selectiva. Separar grupos train/validación/test y holdout; vocabulario solo train, calibración solo validación y cinco semillas fijadas antes de experimentar. Comparar baseline, modelos y ONNX/ARM64 con métricas reales. No publicar, desplegar ni transferir artefactos sin autorización independiente.
