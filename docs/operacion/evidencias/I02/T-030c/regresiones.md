# T-030c · Búsqueda y colaboración

En 3fe2b6b, la traza Revoked de search.json carga resultados y recibe un rechazo al solicitar la página siguiente. AppointmentSearch conservaba la fila anterior y su cursor. Fallaron seis casos con respuestas 401, 403 y 404 en español e inglés. Ahora se descartan las filas, el cursor y el detalle antes de notificar la pérdida de sesión o mostrar el aviso.

La traza View de links.json presenta una solicitud pendiente con revisión vigente. CollaborationLists ofrecía iniciar ApprovalChallenge pese a contener título, motivo o lugar de solo espacios. Fallaron cuatro casos, incluido un parche con título modificado y lugar vacío. El guardado del backend exige texto no vacío tras recortar espacios. El cliente ya exige lo mismo antes de ofrecer la aprobación.

Con la ampliación autorizada en TASKS.md, las dos suites pasan los 192 casos sin modificar sus aserciones. El borrador de links.patch está incorporado íntegro al runner. La prueba usa datos ficticios y no solicita una aprobación real.

`pnpm exec vitest run apps/mobile/tests/coverage-mobile-links.test.tsx apps/mobile/tests/coverage-mobile-search.test.tsx`
