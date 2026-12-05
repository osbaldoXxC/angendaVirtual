---
name: context-efficiency
description: Reduce contexto, lecturas y tokens mediante auditoría diferencial sin saltar pruebas.
---
# context-efficiency

Lee `docs/agentes/EFICIENCIA-TOKENS.md`, `docs/vigente/INDICE.md` y la ficha activa. Carga únicamente contratos, rangos AP y skills pertinentes a la tarea o subtarea (los subagentes cargan solo las suyas). Reutiliza evidencia previa válida e invalida de forma diferencial solo cuando cambien código relevante, contratos, dependencias, permisos, configuración o estado Git. No cargar histórico completo, `node_modules`, corpus, pesos ni logs masivos; no guardar secretos en checkpoint ni inventar ahorros sin telemetría real.
