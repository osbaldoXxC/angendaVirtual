# ML07 — avance local: comparación SHA-256

Estado: PARCIAL. Base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`; Windows, Node v24.22.3; 2026-12-07. Los cambios no pertenecen al SHA base.

Se preparó una función experimental que compara bytes con un SHA-256 hexadecimal suministrado por una fuente previamente confiable. Rechaza entradas y hashes malformados y usa comparación de longitud fija. No autentica el origen de la referencia, verifica un manifiesto, vincula componentes ni autoriza cargar o activar artefactos. La obtención confiable del manifiesto y su firma siguen pendientes; no integrar como gate suficiente. No accede a archivos ni infraestructura.

- AP933: prueba unitaria parcial de discrepancia y entradas inválidas; no prueba bloqueo de carga/activación ni autenticidad de manifiesto.
- AP932 y AP953: NO EJECUTADOS; faltan contrato de manifiesto, origen confiable y verificación conjunta del release. Otros AP de optimización, activación, retención y rollback: NO EJECUTADOS.
- `node --experimental-test-coverage --test tests/ml07-sha256.test.mjs`: PASS, tres pruebas. Node reporta 100% de líneas, ramas y funciones del archivo; no mide sentencias ni cobertura global.
- `node --check` para código y prueba: PASS. Lint, format:check y typecheck: NO EJECUTADOS; herramientas locales ausentes y no instaladas.

ML06 no se considera completado; no se evaluó ni seleccionó modelo o runtime, ni se subió nada a S3, activó versión, probó rollback o verificó presupuesto/RAM. Esto no cierra ML07.
