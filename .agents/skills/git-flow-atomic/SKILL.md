---
name: git-flow-atomic
description: Gestiona ramas feature locales y commits lógicos, coherentes y verificables sin límite de líneas.
---
# git-flow-atomic

Consulta `docs/gobierno/GIT-FLOW.md` y la ficha activa. Trabaja en rama `feature/<id>-<descripcion>` (o `fix/...`) desde `develop` limpia, verificada y con dependencias integradas; prohibidos commits directos en `main` ni `develop`. Cada commit debe representar un cambio lógico, coherente, verificable y revisable, sin límite obligatorio de líneas: divide solo por límites funcionales naturales y permite commits indivisibles (lockfiles, migraciones, archivos generados, configuraciones, suites de pruebas, componentes completos y cambios estructurales autorizados). Revisa `git diff --stat`, `git diff --check` y `git diff --cached`, usa staging explícito, ejecuta pruebas aplicables y evita secretos o cambios fuera de alcance. Crea commits locales dentro de la tarea autorizada sin pedir permiso por commit; `push`, PR, merge, rebase, tag, release, deploy y comandos destructivos requieren autorización explícita.
