# ML09 — avance local: duración decodificada

Estado: PARCIAL. Base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`; Windows, Node v24.22.3; 2026-12-07. Los cambios no pertenecen al SHA base.

Contador aislado de cuadros decodificados a frecuencia fija suministrada por el decodificador: acepta hasta 60 segundos inclusive y rechaza permanentemente el exceso o conteos inválidos. Acumula exactamente con BigInt y no conserva audio. El integrador debe proporcionar frecuencia real estable y contar todos los cuadros, detener y descartar el procesamiento ante rechazo, y manejar cambios de frecuencia; el contador no detecta metadatos falsos ni controla el decodificador.

- AP411, AP412, AP865 y AP879: solo prueba unitaria parcial del límite de duración; no prueba formato, autenticación, duración declarada falsa, expansión, bytes, interrupción ni ausencia de ejecución parcial.
- `node --experimental-test-coverage --test tests/stt-decoded-duration.test.mjs`: PASS, cuatro pruebas. Node reporta para el archivo 100% en líneas, ramas y funciones; no mide sentencias ni cobertura global.
- `node --check` para código y prueba: PASS.
- Lint, format:check y typecheck: NO EJECUTADOS; herramientas locales ausentes y no instaladas.
- AP413–AP416, AP863–AP864, AP866 y AP873–AP882: NO EJECUTADOS como casos completos. Unidad exacta de MB, decoder, formatos, límites de buffers, coordinación, limpieza integral, medición de expansión y pruebas reales siguen pendientes.

ML01 y M01 no se consideran completados. No existe integración con streaming ni motor, no se ha verificado que el proceso no persista audio y no se ha evaluado Vosk/ARM64. El bloque no demuestra seguridad, capacidad o cierre de ML09.

## Límite de bytes pendiente — 2026-12-07

El contador de duración no valida tamaño. El límite anunciado de 10 MB no puede
implementarse fielmente hasta definir su equivalencia exacta en bytes y los
límites de transporte/decodificación, como exige
`docs/arquitectura/17-POLLING-RESILIENCIA-Y-AUDIO.md`. Control de bytes:
NO IMPLEMENTADO y NO EJECUTADO. No se autorizó ni ejecutó audio real.
