# Prompts de ejecución Codex — v2.1
No ejecutar tareas no autorizadas automáticamente. Dentro de una tarea autorizada aplican Categoría A (operaciones locales ordinarias sin nuevas preguntas), Categoría B (decisiones técnicas cubiertas por arquitectura o pruebas; agrupar preguntas reales) y Categoría C (operaciones sensibles con aprobación explícita). Los prompts por tarea están en `docs/gobierno/tareas/<ID>.md`.

## Auditoría inicial A01 (solo lectura cuando se solicite)
Usar `docs/agentes/A01-PROMPT-INICIAL.md`. Actúa como auditor técnico de solo lectura sobre el repositorio existente y su estado actual en `develop`. Lee AGENTS, ficha A01, índice vigente y solo rangos/contratos pertinentes (sin recargar histórico no pertinente). Inspecciona `git status`, rama, SHA, historial reciente y módulos implementados/parciales sin divulgar secretos ni mutar archivos. Entrega inventario real, discrepancias, AP y plan siguiente con evidencias reales.

## Plantilla de implementación de un módulo (A02–I03)
Tarea [ID], base `develop` [SHA], autorización [registro]. Aplica **auditoría diferencial** (solo cambios en código relevante, contratos, dependencias, permisos, configuración y estado Git; reutiliza evidencia vigente). Lee ficha, documentos mínimos, skills relevantes (subagentes solo las de su subtarea) y AP aplicables.
- Trabaja en rama `feature/<id>-<descripcion>` desde `develop` verificada, sin commits directos en `develop`/`main`.
- **Categoría A sin nuevas preguntas:** editar código dentro del alcance, crear/actualizar pruebas, ejecutar tests locales permitidos, corregir errores, correr `lint`/`format:check`/`typecheck`, refactorizar lo necesario para la funcionalidad, documentar proporcionalmente y crear commits locales coherentes.
- **Política de commits:** cada commit debe representar un cambio lógico, coherente, verificable y revisable, sin límite obligatorio de líneas; revisar diff y usar staging explícito antes de confirmar.
- **Paralelismo:** asigna al menos el 70% del trabajo técnico y documental delegable a un máximo de ocho subagentes simultáneos, sin crear asignaciones triviales ni permitir delegación anidada. Agrupa subtareas relacionadas y aísla archivos y contratos.
- **Verificación:** durante la implementación, ejecuta comprobaciones dirigidas para desbloquear trabajo o detectar fallos críticos y los mínimos indispensables ante cambios sensibles. Consolida pruebas, regresiones y evidencia del alcance al cierre del módulo.
- **Categoría B/C:** si surge decisión fuera de arquitectura/pruebas aprobadas, agrúpala en una sola consulta; push normal, PR y merge a develop están autorizados para módulos completos que cumplan todos los controles; rebase, deploy, instalación no aprobada y cambios destructivos requieren autorización específica.

## Revisión e integración (autorizaciones separadas)
Revisa diff y pruebas del SHA exacto sin alterar alcance. Confirma dependencias integradas, ausencia de secretos, verificación consolidada, AP y gates de integración aplicables. Abre un PR por módulo con autorización vigente y comprueba CI y revisión del commit final. El merge en `develop` está autorizado al cumplir todos los controles del módulo. Promoción `develop` a `main` por entregable y publicación/deploy exigen autorización independiente. Si hay conflicto o divergencia, detente sin reset/rebase/force.

## Checkpoint para nueva sesión
ID/estado; objetivo y fuera de alcance; SHA base y rama; último SHA; archivos y diff; contratos/ADR y AP pertinentes; skills activas; comandos/evidencia PASS/FAIL/NO EJECUTADO (reutilizable mientras no cambien SHA, contratos, permisos o dependencias); bloqueos y decisiones; siguiente paso autorizado. Sanitizar datos y evitar recargar historial completo.
