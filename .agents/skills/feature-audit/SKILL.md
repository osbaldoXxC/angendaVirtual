---
name: feature-audit
description: Realiza auditoría diferencial del estado real de una funcionalidad antes de modificarla.
---
# feature-audit

Consulta `docs/vigente/INDICE.md` y la ficha activa. Ejecuta auditoría diferencial sobre código relevante, contratos, dependencias, permisos, configuración y estado Git; reutiliza evidencia previa en `docs/operacion/` o checkpoints cuando siga vigente para el SHA actual y no repitas auditorías completas antes de cada subtarea. Distingue implementado, parcial, ausente y desconocido con archivo/línea cuando exista, sin duplicar implementaciones. Registra AP aplicables y bloqueos reales antes de codificar; en A01 opera en solo lectura.
