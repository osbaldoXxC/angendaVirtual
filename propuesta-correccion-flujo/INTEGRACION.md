# Corrección: filtros en calendario por día y semana

Base: checkout `respaldo-consolidado/angendaVirtual`, HEAD `a4975dc4254a7f6a0b16ad0656682a7de6d245a0`. `AgendaView.jsx` tenía cambios no confirmados; SHA-256 del contenido leído `0ab7d31a7ab6f264ec449dfd23ee7a7a2b515efe504eba72b29fd5cc883ef644`. El checkout fuente no se modificó.

Evidencia estática: `CalendarNavigator` consulta día o semana mediante `onLoadMonth` y solo presenta la lista del período si `appliedFilters.fromDate/toDate` coincide con el período. En `AgendaView`, el envío del formulario de búsqueda reconstruía filtros sin esos dos campos. Así, al introducir texto y buscar desde día o semana la consulta se amplía a todas las fechas y desaparece la lista del período. La paginación también pasa a usar filtros sin rango. La misma pérdida afecta el mes consultado.

La copia propuesta conserva el rango aplicado cuando se envía una búsqueda sin fecha individual. Si se establece una fecha individual se omite el rango: el backend rechaza su combinación con `date`. Se mantienen el resto de filtros, página inicial y revalidación existentes.

Integración: trasladar el único cambio del manejador `onSubmit` de `apps/web/src/AgendaView.jsx`, comparando antes con el hash indicado y preservando modificaciones ajenas. No modifica backend. Por instrucción no se crearon ni ejecutaron pruebas, lint, typecheck o build; el diagnóstico se basa en lectura del código. Verificar búsqueda y paginación en día, semana y mes, fecha individual, limpiar fecha y cambio de agenda, con respuestas sintéticas y backend vigente. No se declara cierre ni resultado de gates.
