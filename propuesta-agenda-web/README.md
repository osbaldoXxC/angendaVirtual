# Propuesta: agenda mensual paginada

El selector de mes consulta el nuevo rango civil inclusivo `fromDate`/`toDate` del endpoint de citas existente. Cada celda muestra las citas autorizadas de la página actual y permite abrir su detalle. El aviso y los controles de paginación existentes dejan claro que puede haber más resultados; elegir un día consulta ese día. Crear, editar y las demás acciones siguen usando los flujos existentes. El rango filtra `civilDate`, no todos los días ocupados por una cita de varios días.

## Integración

Base examinada: checkout `respaldo-consolidado/angendaVirtual`, HEAD `a4975dc4254a7f6a0b16ad0656682a7de6d245a0`. Archivos base y SHA-256: `apps/web/src/AgendaView.jsx` (modificado previamente) `FFC89F9B5B15FD0840BE22FB44C9F0D2B2286AEE8710E75933F2E82FF49C36D3`; `apps/backend/src/manual-agenda.ts` `66289347F91EA1ADD9AA8B3322A2A1CA6D63342B3725EDD758F3CD7FF1C2827A`; `docs/backend/CONTRATO-AGENDA-HTTP.md` `5DB6A2DA94B84C68B128F7E9BBBF33F2636E4FB0E1A285293AC03B523EDA019E`.

Integrar los cambios de los tres archivos modificados sobre su estado vigente y copiar `apps/web/src/CalendarNavigator.jsx`. No sustituir archivos completos sin reconciliar cambios concurrentes. El backend debe integrarse antes que el cliente. No se modificaron asignaciones ni acuses.

No se crearon ni ejecutaron pruebas, lint o compilación por instrucciones del encargo. Antes de integrar, verificar especialmente filtros inválidos, límites inclusivos, 200/304 y revocación, privacidad, cambio de mes, paginación, idiomas, teclado, lector de pantalla, zoom y temas. La paginación existente no es una instantánea: cambios concurrentes pueden desplazar resultados entre páginas. No se afirma cierre W01 ni conformidad de accesibilidad.
