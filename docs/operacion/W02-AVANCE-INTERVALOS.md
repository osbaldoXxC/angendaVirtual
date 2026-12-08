# W02 — avance local: intervalo de recordatorios

Estado: PARCIAL. Base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`; entorno Windows, Node v24.22.3; 2026-12-07. Los cambios aún no forman parte del SHA base.

Se preparó una comprobación de rango aislada para el cliente: un minuto a 365 días, inclusivos. La entrada numérica se expresa internamente en segundos, sin determinar unidades ni precisión de interfaz. La comprobación no autoriza, persiste ni guarda preferencias; el backend debe volver a validar. No se determina el máximo de 20 mediante intervalos brutos: se aplica a instantes efectivos deduplicados por cita y destinatario.

- AP136–AP137 y AP151–AP154: prueba parcial de rango y entradas ambiguas; no prueba guardado, transacciones ni validación del servidor.
- AP138 y AP155–AP158: NO EJECUTADOS; deduplicación y conteo efectivos requieren sus contratos e integración.
- `node --test tests/web-reminder-interval.test.mjs`: PASS, 2 pruebas.
- `node --experimental-test-coverage --test tests/web-reminder-interval.test.mjs`: PASS, reporte Node para el archivo: líneas, ramas y funciones 100%; no mide sentencias ni cobertura global.
- Lint, format:check y typecheck: NO EJECUTADOS, herramientas locales ausentes; sin instalación autorizada. Playwright/axe, navegadores reales y WCAG manual: NO EJECUTADOS; aún no existe aplicación web funcional.

W01, A06 y A07 no se consideran completados. Falta integrar esta regla con la UI y contratos definitivos de preferencias, validación del servidor y revalidación; también siguen pendientes bandejas, acuses, avisos, búsqueda, accesibilidad y gates de W02. No declarar cerrado W02 ni sus AP con esta evidencia.
