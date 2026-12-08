# Continuidad autónoma

Actualizado el 8 de diciembre de 2026. Rama `feature/a05-agenda-manual`, commit de trabajo `3ea8bdf`.

- A05 sigue en desarrollo; no se declara completado ni integrado. El commit `3ea8bdf` contiene el historial para asistentes y la corrección de citas pasadas, revisados y verificados localmente.
- El usuario confirmó que una cita sin fin pasa al terminar su fecha local y que el historial de asistentes comprende únicamente revisiones compartidas generadas durante su vínculo vigente. Las decisiones están registradas en las fuentes vigentes y las implementaciones tienen pruebas dirigidas, incluidas revocación concurrente y límite de fecha local.
- La privatización está preparada con adaptador sintético; sin integración real de efectos A06 responde 503. Los demás bloqueos identificados están en `docs/gobierno/BLOQUEOS-AUTONOMOS.md`.
- Verificación local del 8 de diciembre de 2026 en `03e7661` más el diff de historial y corrección: Node 24.22.3, PostgreSQL 18.7 sintético, 31 migraciones y 32 pruebas de seis suites dirigidas PASS; typecheck, lint, formato y `git diff --check` PASS. Una campaña anterior en Node 22 falló dos pruebas; se corrigió un fixture y se repitió con Node 24. Cobertura y CI del módulo no ejecutados.
- Verificación local de renombrado de categorías y nombres históricos sobre `f944728` más diff: Node 24.22.3, PostgreSQL 18.7 sintético, 32 migraciones y 34 pruebas de seis suites dirigidas PASS; typecheck, lint, formato y `git diff --check` PASS. Los snapshots sin evidencia previa conservan `categoryNames: null`; cobertura y CI no ejecutados.
- W01 conserva trabajo independiente en `feature/w01-web-base`, último commit local conocido `aa8d325` y un cambio previo en `apps/web/src/style.css` sin confirmar. Verificar el estado antes de editar.
- ML02 tiene una herramienta JSONL en `feature/ml02-herramientas`, commit local `cc99f1c`; su suite dirigida pasó 7/7 con Python 3.12.4. No se ha aprobado el catálogo ni ejecutado entrenamiento o revisión humana.
- PR de estos cambios: no creado en este trabajo. Próximo paso: completar las subtareas independientes autorizadas de A05 y ML02 y cerrar las verificaciones de cada módulo.
