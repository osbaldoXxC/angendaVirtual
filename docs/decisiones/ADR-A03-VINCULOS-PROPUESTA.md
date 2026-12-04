# A03 — Propuesta de vínculo entre propietario y asistente

Estado: esquema mínimo autorizado para implementación y pruebas ficticias por
el objetivo del usuario; no autoriza accesos ni cierra decisiones pendientes.

## Alcance

Añadir una representación mínima para la relación entre dos cuentas existentes.
Una cuenta puede poseer su agenda y asistir a varios propietarios. Un vínculo
no concede acceso por sí mismo: el backend debe comprobar sesión, identidad,
estado y permisos vigentes antes de cada operación.

## Esquema propuesto

- `owner_assistant_links`: identificador UUID, `owner_id`, `assistant_id`,
  `status` y `revision`.
- Ambas referencias apuntan a `users.id`, son obligatorias y restringen el
  borrado físico de las cuentas referenciadas. Prohibir la autorrelación.
- Una restricción única impide duplicar la pareja propietario/asistente.
- `status` distingue vínculo activo y revocado; `revision` es un entero positivo
  que aumenta exactamente en uno en cada modificación. Un trigger de PostgreSQL
  lo exige y mantiene inmutables el identificador y la pareja de cuentas; una
  actualización no puede transferir una relación a otra cuenta.
- No se expone ninguna operación de alta, consulta o revocación a clientes en
  este corte. No se presupone que la posesión de un identificador autorice nada.

## Verificación prevista

Migración y restauración en PostgreSQL aislado con datos ficticios; pruebas de
referencias inexistentes, autorrelación, unicidad concurrente de la pareja,
restricción de borrado, revisión y estado inválidos, y rollback. Registrar
comandos, SHA y resultados reales. Las pruebas de autorización y revocación
efectivas requieren identidad y sesiones de A04 y permanecen NO EJECUTADAS.

## Fuera de alcance y pendientes

Esta tabla no conserva por sí sola el historial ni implementa permisos,
invitaciones o reactivación. La política de reactivación, historial, auditoría,
permisos y las transacciones de revocación requieren diseño y aprobación antes
de habilitar operaciones afectadas. No se modifican las tablas de citas ni se
interpreta la relación como prueba de autorización.

La propuesta no cierra el modelo completo de A03, los contratos de A04, los
gates de seguridad ni las decisiones de recuperación y contraseñas pendientes.

Fuentes: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`,
`docs/decisiones/ADR-A03-PROPUESTA.md` y `docs/gobierno/tareas/A03.md`.
