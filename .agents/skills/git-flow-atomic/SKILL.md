---
name: git-flow-atomic
description: Gestiona ramas feature locales y commits lógicos, coherentes y verificables sin límite de líneas.
---
# git-flow-atomic

Consulta `docs/gobierno/GIT-FLOW.md` y la ficha activa. Trabaja en rama `feature/<id>-<descripcion>` (o `fix/...`) desde `develop` limpia, verificada y con dependencias integradas; prohibidos commits directos en `main` ni `develop`. Cada commit debe representar un cambio lógico, coherente, verificable y revisable, sin límite obligatorio de líneas: divide solo por límites funcionales naturales y permite commits indivisibles (lockfiles, migraciones, archivos generados, configuraciones, suites de pruebas, componentes completos y cambios estructurales autorizados). Revisa `git diff --stat`, `git diff --check` y `git diff --cached`, usa staging explícito, evita secretos o cambios fuera de alcance. Agrupa subtareas y commits en una rama y un PR por módulo. Consolida las pruebas al cierre conforme a `verification-gates` y verifica CI sobre el commit final. El usuario autoriza push normal, PR y merge a `develop` para cada módulo completo del alcance aprobado, tras CI, revisión y controles requeridos sobre el commit final. Rebase, tag, release, deploy y operaciones destructivas requieren autorización específica.
