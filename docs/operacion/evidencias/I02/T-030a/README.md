# T-030a · Calendarios de Web y Móvil

Máquina A, Windows, Node 24.22.3, pnpm 11.25.0. Base `3b6e2fa`. AP763 y G05 siguen parciales. El tablero de T-030 se mantiene en el PR #93.

Con `tla-ts@0.0.24` instalado globalmente, desde la raíz ejecutar

```sh
node docs/operacion/evidencias/I02/T-030a/generate.mjs
pnpm exec vitest run apps/web/tests/coverage-calendars.test.ts apps/mobile/tests/coverage-calendars.test.ts
pnpm verify
pnpm test:coverage
```

El generador usa la API con archivos virtuales para evitar la recursión al buscar el paquete en Windows. Un argumento opcional indica un directorio existente para exportar Program.tla y Program.cfg. El verificador usa también los módulos en memoria del compilador. La proyección de los cuatro hooks tiene 13 estados alcanzables. Se verifican dos invariantes y se niega cada objetivo por separado para obtener un testigo. Esos cuatro contraejemplos son esperados. El modelo no prueba la implementación por sí solo.

Vitest reproduce cada acción sobre los hooks con React, un componente sin interfaz y transporte ficticio. Se comprueban ruta, cursor, identidad de las filas, estado y aviso de sesión. La traza de paginación se concreta con ocho defectos de respuesta civil y siete de respuesta temporizada. Las otras tres cubren un 401 antiguo tras refrescar, un 401 vigente y un 503 seguido de una página vacía. Son 21 casos por cliente. Móvil usa el renderer de Web en Node. La campaña no comprueba la interfaz nativa.

| V8 | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Cuatro hooks antes | 0/176 | 0/40 | 0/193 | 0/209 |
| Cuatro hooks después | 170/176 | 36/40 | 168/193 | 195/209 |
| Global antes | 14,54 % | 14,13 % | 10,19 % | 13,85 % |
| Global después | 15,20 % | 15,01 % | 10,76 % | 14,54 % |

Modelo, pruebas dirigidas (42), formato de las pruebas y verificación PASS. Vitest aprobó 400 casos y omitió 34. Node/Edge aprobó 27. La medición V8 de Vitest no incorpora la campaña de integración, los contadores de Edge ni la agregación con Istanbul.
