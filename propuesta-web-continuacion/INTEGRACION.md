# Propuesta W01: vistas de día y semana

Base: checkout `respaldo-consolidado/angendaVirtual`, HEAD `a4975dc4254a7f6a0b16ad0656682a7de6d245a0`. `CalendarNavigator.jsx` era archivo no rastreado en ese checkout, SHA-256 `97fc1c0219440de1711d8f8a1caf239b58fe120d24c1a0f9524fe162a485dc35`; `AgendaView.jsx` tenía cambios, SHA-256 `0ab7d31a7ab6f264ec449dfd23ee7a7a2b515efe504eba72b29fd5cc883ef644`. El checkout fuente no se editó.

La copia de `CalendarNavigator.jsx` añade vistas de día y semana, accesibles mediante botones, con navegación por período, selección de fecha y apertura del detalle existente. La semana comienza en lunes. Las consultas usan el callback existente y sus parámetros `fromDate`/`toDate`, manteniendo la búsqueda, filtros, paginación, autorización y revalidación que proporciona `AgendaView`; cada vista avisa que muestra la página actual. Fechas civiles se manejan como fechas, sin calcular instantes ni desplazar zonas horarias de citas.

Integración: comparar el archivo propuesto con el de entrada identificado por hash y trasladar solo el cambio del componente a la rama del módulo. No requiere modificación de backend ni dependencias. La selección múltiple de categorías ya existe en el editor de la base y no se modifica aquí. La vista es una lista de días y eventos de la página, no una cuadrícula horaria; no declara compatibilidad ni accesibilidad verificadas.

Estado sin validar. No se crearon ni ejecutaron pruebas, lint, typecheck o compilación por instrucción. Verificar con datos ficticios paginación, filtros, cambio de agenda, cambio de vista, inicios de semana, límites de mes/año, revocación, navegación por teclado, anuncios y ambos idiomas. No se declara cierre W01 ni gates.
