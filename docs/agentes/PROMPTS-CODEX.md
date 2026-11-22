# Prompts de ejecución Codex — v2.0
No ejecutar automáticamente. Usar una ficha activa por turno; los prompts específicos están en `docs/gobierno/tareas/<ID>.md`.

## Auditoría inicial A01 (primer encargo tras v2.0 y autorización)
Usar el prompt completo `docs/agentes/A01-PROMPT-INICIAL.md`. Actúa como arquitecto y auditor técnico. Identifica el repositorio privado existente y su acceso permitido sin inventar ruta ni crear repo. Si falta, informa el bloqueo y limita la revisión a documentos disponibles. Lee AGENTS y ficha A01, consulta solo skill/rangos pertinentes. Audita en lectura `git status`, rama, SHA, historial y remotos sin divulgar credenciales, herramientas/versiones, dependencias, arquitectura y permisos. No fetch sin autorización; no instalar, cambiar archivos, crear ramas, implementar, entrenar ni desplegar. Clasifica contradicciones, AP, decisiones pendientes por tarea y plan A02. Entrega reporte con evidencias reales y solicita autorización explícita para A02. No declares completada auditoría real sin repo.

## Plantilla de implementación de una tarea
Tarea [ID], SHA [verificado], autorización [registro]. Audita antes de modificar. Lee ficha, documentos mínimos, skills necesarias y AP aplicables; identifica archivos, subtareas, dependencias y riesgos. Si falta autorización o decisión bloqueante, no implementes el paso afectado. Trabaja en feature local desde develop limpia verificada, sin commits directos en develop/main. Pruebas aplicables y diff antes de commit; máximo 200 altas+bajas, sin excepciones automáticas. Registra evidencia y limitaciones, sin inventar resultados. Detente después del reporte; no push, PR, merge, rebase, deploy ni ampliar alcance por inferencia.

## Revisión e integración (autorizaciones separadas)
Revisa diff y pruebas del SHA exacto sin cambiar nada. Confirma que dependencias están integradas, secretos ausentes y gates aplicables cumplidos. Reporta riesgos y solicita aprobación individual del merge en develop, incluyendo origen, destino, SHA y método. Promoción develop a main por entregable exige nueva autorización; ninguna autorización de merge permite push, release, deploy o apply. Si hay conflicto o divergencia, detente sin reset/rebase/force.

## Checkpoint para nueva sesión
ID/estado; objetivo y fuera de alcance; SHA base y rama; último SHA; archivos y diff; contratos/ADR y AP pertinentes; herramientas/skills activas; comandos/evidencia PASS/FAIL/NO EJECUTADO; bloqueos y decisiones; siguiente paso autorizado. Sanitizar datos; invalidar al cambiar base/contratos/permisos. No releer historial ni cargar corpus/logs completos salvo necesidad demostrada.
