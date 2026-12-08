# ML01 — avance local: spans Unicode

Estado: PARCIAL. Base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`; Windows, Node v24.22.3; 2026-12-07. Los cambios no pertenecen al SHA base.

Se añadió una comprobación experimental de correspondencia exacta de un span con offsets por puntos de código y fin exclusivo, según `docs/ml/ANOTACION-DATASET.md`. Preserva texto original y distingue caracteres fuera del plano básico de las unidades UTF-16; no normaliza ni selecciona etiquetas. No valida el esquema completo, BIO, solapes, privacidad, procedencia, anotaciones o autorización y no habilita NLU ni construcción de corpus.

- AP887, AP918 y AP919: solo evidencia unitaria parcial de reconstrucción de spans; no comparación de anotadores o tokenizadores. No se declara ningún AP completo.
- AP969: el catálogo sigue pendiente; el helper no selecciona intenciones ni permite entrenar. No se ha ejecutado un gate integral de catálogo.
- AP970–AP975 y AP883–AP885: NO EJECUTADOS; ambigüedad, autorización de alternativas, longitud y segmentación no son parte de este bloque.
- `node --experimental-test-coverage --test tests/ml01-exact-span.test.mjs`: PASS, tres pruebas. Node reporta 100% de líneas, ramas y funciones para el archivo; no mide sentencias ni cobertura global.
- `node --check` para código y prueba: PASS. Lint, format:check y typecheck: NO EJECUTADOS; herramientas locales ausentes y no instaladas.

Pendientes: aprobación explícita del catálogo y entidades, contrato completo y gates de ML01, validación humana y posterior integración. No se generó corpus ni se entrenó modelo; este avance no cierra ML01 ni autoriza ML02.
