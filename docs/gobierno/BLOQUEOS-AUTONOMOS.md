# Bloqueos autónomos

| Subtarea | Causa y dependencia | Trabajo pendiente y condición de desbloqueo |
|---|---|---|
| A05 · Privatización con efectos | Las asignaciones, solicitudes y avisos de A06 todavía no están integrados. La operación devuelve 503 cuando falta el adaptador transaccional. | Implementar y verificar la invalidación real y su integración offline antes de habilitar la privatización. |
| A05 · Búsqueda por responsable | Aún no existe una relación de asignaciones de A06 en esta rama. | Integrar el modelo autorizado de responsables y filtrar dentro del alcance autorizado. |
| A05 · Cierre con responsables y avisos | A05 aún no cuenta con el modelo de asignaciones ni avisos de A06. | Verificar responsables vigentes y efectos sobre avisos al integrar A06. |
| A04/W01 · Integración de selección de sesión | Backend y cliente implementados en ramas separadas; aún no se ha probado el conjunto con ambos commits integrados ni completado los gates de módulo. | Integrar conforme al flujo autorizado y verificar extremo a extremo la selección propia, revocación y emisión atómicas. |
| A04 · Contención si falla la auditoría | El diff local de auditoría revierte la revocación si no puede insertar el registro y una sesión anterior puede seguir activa. No existe un gate operativo independiente compartido y durable que bloquee el acceso afectado. | Diseñar e implementar denegación durable y revalidación en todas las fronteras, y demostrar bloqueo tras fallo y reinicio; si no es posible persistir la intención, impedir acceso hasta reconciliación mediante un control operativo verificable. Mantener inactiva la integración real afectada. |
| ML01 · Catálogo semántico | El usuario aprobó cuatro decisiones de intención y segmentación y los nombres candidatos de tres entidades; faltan fronteras BIO, evaluación del rechazo de entradas desconocidas y representación final. | Completar las evaluaciones y aprobar el contrato antes de declarar el catálogo verificado. La preparación local de herramientas ML02 puede continuar sin corpus ni entrenamiento. |
| ML02 · Doble revisión | El usuario designó a Ari y Alex; su identidad, disponibilidad e independencia aún no se han verificado. | Confirmar esas condiciones y contar con catálogo y autorización aplicables antes del piloto y corpus. |
| Integración y publicación | Faltan los gates aplicables, evidencias de recuperación, dispositivos y revisión legal según corresponda. | Completar las pruebas, decisiones y autorizaciones correspondientes antes del gate afectado. |

Las tareas locales independientes pueden continuar. No se declara bloqueado un módulo completo por esta tabla.
