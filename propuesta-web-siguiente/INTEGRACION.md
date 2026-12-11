# Propuesta W02: filtros de búsqueda existentes

Base leída: checkout `respaldo-consolidado/angendaVirtual`, HEAD `a4975dc4254a7f6a0b16ad0656682a7de6d245a0`; SHA-256 del archivo de entrada `AgendaView.jsx`: `4c1c3d70ac122d18b30aa9ba0567a4d3862ffe769455fd4864d4aeee4d2a3387`.

El archivo de entrada ya tenía modificaciones no confirmadas respecto de HEAD; el hash identifica el contenido exacto leído. El archivo `apps/web/src/AgendaView.jsx` de esta propuesta agrega a la búsqueda los parámetros ya aceptados por `manual-agenda.ts`: `title`, `reason`, `location` y `priority` (LOW, NORMAL, HIGH, URGENT). Los filtros se conservan en paginación y actualización, se aplican al navegar por fecha o mes y se eliminan al ocultar la aplicación, cambiar contexto o consultar eliminadas. Las consultas continúan mediante la caché RAM existente, con revalidación por solicitud y autorización de servidor; no se añaden dependencias, persistencia ni mutaciones.

Integración: comparar la copia propuesta con el archivo de entrada y trasladar únicamente sus cambios a la rama del módulo. No sobrescribir ciegamente si otras propuestas modifican `AgendaView.jsx`; resolver sus cambios en conjunto. Verificar coincidencia del archivo base antes de aplicar. El checkout fuente no se modificó.

AP candidatos: AP284 (filtros autorizados), AP285 (exclusión de comentarios en búsqueda), AP289 y AP290 (cambio de contexto y revalidación). La API actual no expone filtro de responsable ni implementa tolerancia ortográfica demostrada, por lo que esta propuesta no declara AP284 completo ni AP286. Criterios de acceso y privacidad siguen sujetos a verificación integrada.

Estado: implementación propuesta sin validar. Por instrucción no se crearon ni ejecutaron pruebas, lint, compilación o typecheck. Antes de integrar y cerrar: revisar permisos y búsqueda con datos ficticios, paginación, cambio de contexto, revalidación, estados y accesibilidad bilingüe; registrar comandos, SHA y resultados reales. No se declara cumplimiento de gates ni soporte de navegadores.

