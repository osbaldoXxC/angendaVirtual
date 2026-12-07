# Purga controlada de citas de agenda manual

`createManualAgendaPurge` es una operación interna sobre una cita. Recibe `calendarId`, `eventId`, la revisión esperada y un modo `preview` o `execute`. El llamador interno debe proveer un reloj de servidor y una política operativa que devuelva el identificador de un operador autorizado desde contexto confiable. La política debe validar el permiso para la operación y su alcance, los impedimentos de conservación y las garantías de reconciliación de supresiones. Un objetivo inexistente, fuera del alcance autorizado o sin espacio para una revisión de auditoría devuelve `not-eligible`. La ejecución exige protección RPO verificable dentro de la transacción. La vista previa evalúa elegibilidad y autorización sin modificar datos.

La operación bloquea la agenda en el mismo orden que la restauración y comprueba que la cita siga eliminada lógicamente, pertenezca a esa agenda y corresponda a la revisión esperada. La elegibilidad comienza al cumplirse 90 días desde la última eliminación lógica. La ejecución elimina primero las versiones con contenido y después la cita. En la misma transacción agrega `PURGED` a la auditoría con identificador de la cita, revisión, actor e instante. La auditoría previa se conserva sin contenido privado y su ventana de 365 días sigue siendo independiente. Un fallo de persistencia revierte toda la operación. Si una restauración se completa primero, la purga queda sin efecto. Una segunda ejecución sobre la misma revisión tampoco vuelve a borrar ni auditar.

La conexión con un procedimiento operativo autorizado, el control de conservación legal, la expiración física de auditoría y la reconciliación de supresiones en respaldos, caché y offline quedan pendientes. Antes de incorporar nuevas relaciones a citas, sus claves foráneas y su retención deben respetar la purga controlada.

## Evidencia dirigida

Base `9e366f3` con el diff de purga. Windows, Node 24.22.3 y PostgreSQL 18.7 efímero con datos ficticios.

- `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` y `prisma generate` · PASS, 20 migraciones y cliente generado.
- `pnpm test:integration apps/backend/tests/manual-agenda-purge.integration.test.ts` · PASS, 2 pruebas. Comprueba AP604, AP606, AP607, AP608, AP610, AP612 y AP613 en el servicio interno. Incluye revisión y agenda ajenas al objetivo, modo de vista previa, RPO insuficiente, respuesta común sin autorización, revisión máxima, rollback ante fallo de auditoría y restauración que gana el bloqueo. Sin ejecución operativa ni verificación de reconciliación en otros módulos.
- TypeScript, ESLint y Prettier dirigidos · PASS.
