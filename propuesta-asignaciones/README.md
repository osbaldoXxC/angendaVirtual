# Propuesta de contención de asignaciones

`manual-agenda.ts.base` es la copia del archivo externo leída al preparar la propuesta; `manual-agenda.ts` incorpora únicamente el bloqueo de altas nuevas hasta integrar los efectos transaccionales. La respuesta para una asignación existente sigue siendo idempotente. No sustituir el archivo externo completo: comparar ambas copias y aplicar el hunk manualmente solo si el contexto sigue vigente.

Faltan revisión y auditoría de la modificación, acuse por responsable y revisión, realización individual y agregada, retirada y efectos de revocación y avisos. No se habilita una interfaz que sugiera que esos flujos existen. Las ediciones de citas con responsables también requieren evaluar su interacción con los acuses. Fuentes: docs/vigente/01-DOMINIO-Y-DATOS.md y docs/producto/DELEGACION-Y-ACUSES.md del checkout externo.

No se crearon ni ejecutaron pruebas, lint, typecheck ni compilación. Propuesta parcial, sin validación ni modificación del checkout externo.
