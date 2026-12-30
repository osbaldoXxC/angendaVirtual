---
name: scope-guard
description: Controla alcance, autorizaciones A/B/C y aislamiento en paralelo antes y durante cambios.
---
# scope-guard

Consulta `docs/vigente/INDICE.md` y la ficha activa. Dentro de una tarea autorizada, ejecuta operaciones locales ordinarias (Categoría A) y decisiones cubiertas por arquitectura o pruebas (Categoría B) sin nuevas preguntas. Detén solo el módulo afectado y agrupa preguntas relacionadas si falta decisión bloqueante o se requiere operación sensible (Categoría C). No introducir features, arquitectura ni dependencias fuera de alcance; en subagentes paralelos, respetar aislamiento estricto de archivos y contratos.
