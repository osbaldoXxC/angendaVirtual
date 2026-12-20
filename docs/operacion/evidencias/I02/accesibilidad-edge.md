# I02.04 · Árbol de accesibilidad y teclado en Edge

**PASS local** para el flujo de vista previa de eliminación de una cita ficticia en una ventana de 320 × 680 px. La prueba carga el punto de entrada web y su CSS en Microsoft Edge mediante `playwright-core`. Las respuestas HTTP se simulan dentro del navegador con un calendario ficticio.

1. Abrir la cita y el editor desde el teclado. El foco llega al encabezado de la región «Eliminar cita».
2. Pulsar Tab desde el encabezado. El foco llega a «Consultar responsables afectados». El árbol de accesibilidad de Edge marca «Confirmar eliminación» como deshabilitado.
3. Simular HTTP 503 en la primera consulta. El mensaje aparece con rol `alert` y el botón de confirmación sigue deshabilitado en el árbol.
4. Reintentar con una vista previa vigente. Edge expone la confirmación habilitada. Tab llega a la confirmación y después a «Volver». Enter cierra el editor y devuelve el foco al botón que lo abrió. El fixture registra cero solicitudes de eliminación.

```powershell
$env:AGENDA_I02_EDGE = '1'
pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage.enabled=false apps/web/tests/i02-coverage.test.tsx
```

Con `AGENDA_W02_AXE_SCRIPT` apuntando a la copia auditada de `axe.min.js` 4.14.1, la suite verifica su SHA-256 antes de cargarla. Los 24 análisis regionales cubren los estados inicial, error de vista previa y confirmación habilitada, en español de México e inglés de EE. UU., con temas claro y oscuro y anchos de 320 y 1.600 px. Se aplican las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y `wcag22aa`. La campaña local en Edge obtuvo cero infracciones y cero resultados inconclusos en esos estados.

**G08 parcial.** La evidencia corresponde al editor de eliminación. Quedan por cubrir los demás flujos críticos, la revisión de conformidad WCAG 2.2 AA y las comprobaciones físicas trasladadas a I02/I03.
