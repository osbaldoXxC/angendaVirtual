# Bloqueos autónomos

| Subtarea | Causa y dependencia | Trabajo pendiente y condición de desbloqueo |
|---|---|---|
| A05 · Privatización con efectos | Las asignaciones, solicitudes y avisos de A06 todavía no están integrados. La operación devuelve 503 cuando falta el adaptador transaccional. | Implementar y verificar la invalidación real y su integración offline antes de habilitar la privatización. |
| A05 · Búsqueda por responsable | Aún no existe una relación de asignaciones de A06 en esta rama. | Integrar el modelo autorizado de responsables y filtrar dentro del alcance autorizado. |
| A05 · Cierre con responsables y avisos | A05 aún no cuenta con el modelo de asignaciones ni avisos de A06. | Verificar responsables vigentes y efectos sobre avisos al integrar A06. |
| W01 · Selección de sesión al llegar al límite | El cliente muestra la respuesta 409 de LOGIN, pero no dispone de un transporte integrado para consultar y seleccionar las sesiones propias durante el desafío. | Integrar un flujo autorizado de listado y selección sin exponer sesiones ajenas, y verificar la revocación y emisión atómicas. |
| Integración y publicación | Faltan los gates aplicables, evidencias de recuperación, dispositivos y revisión legal según corresponda. | Completar las pruebas, decisiones y autorizaciones correspondientes antes del gate afectado. |

Las tareas locales independientes pueden continuar. No se declara bloqueado un módulo completo por esta tabla.
