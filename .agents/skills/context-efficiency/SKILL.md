---
name: context-efficiency
description: Reduce contexto, lecturas y tokens sin saltar pruebas.
---
# context-efficiency

Lee docs/agentes/EFICIENCIA-TOKENS.md. Carga solo documentos/skills pertinentes; usa búsqueda/rangos/diff. Checkpoint corto con revisión, invalidación al cambiar. No caché de secretos. Mide tokens si disponibles, no inventes ahorro. Evita repetir resultados vigentes.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/INDICE.md` y ficha activa. Leer rangos según ficha; no cargar ZIP histórico, prompts repetidos, datos privados, corpus/pesos/logs completos; checkpoint SHA/contratos/permisos y métricas solo reales. Consultar docs/agentes/EFICIENCIA-TOKENS.md.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
