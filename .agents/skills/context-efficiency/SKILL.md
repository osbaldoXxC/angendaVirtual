---
name: context-efficiency
description: Reduce contexto, lecturas y tokens mediante auditoría diferencial y verificación consolidada por módulo.
---
# context-efficiency

Lee `docs/agentes/EFICIENCIA-TOKENS.md`, `docs/vigente/INDICE.md` y la ficha activa. Carga únicamente contratos, rangos AP y skills pertinentes a la tarea o subtarea (los subagentes cargan solo las suyas). Reutiliza evidencia previa válida e invalida de forma diferencial solo cuando cambien código relevante, contratos, dependencias, permisos, configuración o estado Git. Agrupa subtareas relacionadas, pospone la verificación a la fase posterior de validación y registra CI como pendiente durante la programación y comunica solo hitos y bloqueos relevantes. Evita cargar histórico completo, `node_modules`, corpus, pesos ni logs masivos; no guardar secretos en checkpoint ni inventar ahorros sin telemetría real.
