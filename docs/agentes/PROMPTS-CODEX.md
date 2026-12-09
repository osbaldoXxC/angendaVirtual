# Prompts de ejecución Codex — v2.1
No ejecutar tareas no autorizadas automáticamente. Durante implementación no se crean ni ejecutan pruebas ni se ejecutan lint, format:check, typecheck o build; esos controles corresponden a validación posterior. Categoría A se limita a cambios locales de implementación y documentación dentro del alcance. Categoría B cubre decisiones definidas por arquitectura y contratos aprobados. Categoría C mantiene aprobación explícita para operaciones sensibles. Los prompts por tarea están en `docs/gobierno/tareas/<ID>.md`.

## Auditoría inicial A01 (solo lectura cuando se solicite)
Usar `docs/agentes/A01-PROMPT-INICIAL.md`. Actúa como auditor técnico de solo lectura sobre el repositorio existente y su estado actual en `develop`. Lee AGENTS, ficha A01, índice vigente y solo rangos/contratos pertinentes (sin recargar histórico no pertinente). Inspecciona `git status`, rama, SHA, historial reciente y módulos implementados/parciales sin divulgar secretos ni mutar archivos. Entrega inventario real, discrepancias, AP y plan siguiente con evidencias reales.

## Plantilla de implementación de un módulo (A02–I03)
Tarea [ID], base `develop` [SHA], autorización [registro]. Aplica **auditoría diferencial** (solo cambios en código relevante, contratos, dependencias, permisos, configuración y estado Git; reutiliza evidencia vigente). Lee ficha, documentos mínimos, skills relevantes (subagentes solo las de su subtarea) y AP aplicables.
- Trabaja en rama `feature/<id>-<descripcion>` desde `develop` verificada, sin commits directos en `develop`/`main`.
- **Categoría A durante implementación:** editar código dentro del alcance, refactorizar solo lo necesario, documentar proporcionalmente y crear commits locales coherentes. No crear ni ejecutar pruebas o fixtures, ni ejecutar lint, `format:check`, typecheck o build; registrar estos controles como pendientes para validación posterior.
- **Política de commits:** cada commit debe representar un cambio lógico, coherente, verificable y revisable, sin límite obligatorio de líneas; revisar diff y usar staging explícito antes de confirmar.
- **Paralelismo:** asigna la mayor parte del trabajo delegable a un máximo de dos subagentes simultáneos, sin delegación anidada. Agrupa subtareas relacionadas y aísla archivos y contratos.
- **Validación posterior:** al concluir la implementación, consolida pruebas, regresiones, lint, `format:check`, typecheck, build y evidencia aplicable al alcance. Durante implementación no ejecutar verificaciones; registrar controles pendientes.
- **Categoría B/C:** si surge una decisión fuera de arquitectura/pruebas aprobadas, agrúpala en una sola consulta. Push normal, un PR por módulo y merge a `develop` están autorizados cuando se cumplan los controles del módulo; rebase, deploy, instalación no aprobada y cambios destructivos requieren autorización específica.

## Revisión e integración (autorizaciones separadas)
Revisa diff y pruebas del SHA exacto sin alterar alcance. Confirma dependencias integradas, ausencia de secretos, verificación consolidada, AP y gates de integración aplicables. Abre un PR por módulo con autorización vigente y comprueba CI y revisión del commit final. Confirma que el merge a `develop` está dentro de la autorización vigente (origen, destino, SHA y método). Promoción `develop` a `main` por entregable y publicación/deploy exigen autorización independiente. Si hay conflicto o divergencia, detente sin reset/rebase/force.

## Checkpoint para nueva sesión
ID/estado; objetivo y fuera de alcance; SHA base y rama; último SHA; archivos y diff; contratos/ADR y AP pertinentes; skills activas; comandos/evidencia PASS/FAIL/NO EJECUTADO (reutilizable mientras no cambien SHA, contratos, permisos o dependencias); bloqueos y decisiones; siguiente paso autorizado. Sanitizar datos y evitar recargar historial completo.
