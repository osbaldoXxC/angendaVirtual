# ADR A03 — Persistencia y aislamiento

## Decisión sobre el modelo físico existente

El 2026-12-15 el usuario aprobó en A03.02 el modelo físico de las 74
migraciones integradas en `4bc7cec`. La decisión cubre las claves compuestas
por propietario y las restricciones especiales de PostgreSQL. El esquema
Prisma de `53d9291` refleja esas relaciones sin cambiar el SQL instalado.

La decisión de alcance del 2026-12-15 fija el cierre de A03 en la
persistencia y la recuperación local verificadas con datos ficticios.
Se conservan los plazos aprobados de 30 días para respaldos, 15 para logs
y 365 para auditoría. Los datos del ensayo se retiran al terminar.
Cada módulo aprueba las reglas de retención residual y los contratos de
API antes de implementar la operación afectada. I01 e I02 conservan G11
para la recuperación en el entorno operativo. Las migraciones futuras
requieren su propia revisión.

## Alcance inicial (histórico)

- PostgreSQL como fuente de verdad y Prisma en la infraestructura del backend. Ningún cliente accede directamente a Prisma o a credenciales de base de datos.
- Construir primero identidad mínima y agenda: una cuenta puede poseer una agenda propia y actuar como asistente de otros propietarios. El acceso se autoriza en backend; conocer un identificador no concede acceso.
- `users`: identidad técnica y estado mínimo; no decidir aún contraseña, OTP, recuperación ni mecanismos criptográficos de A04.
- `calendars`: identificador técnico y referencia no nula y única al propietario. Crear bajo transacción y restricción de unicidad, con conflicto controlado al intentar duplicar.
- Las claves y relaciones de recursos que dependan de dueño deberán incluir alcance de propietario y referencias compuestas cuando corresponda; no se aceptará un `owner_id` del cliente como autoridad.
- No permitir cascadas físicas que eliminen datos de otros propietarios. Operaciones dinámicas requieren autorización y transacción; las constraints no sustituyen la autorización.
- No introducir tablas de citas, vínculos, sesiones u otros módulos con semántica o contratos aún sin aprobar. Este primer corte no implementa el registro ni crea agenda automáticamente.

## Primer esquema físico propuesto para revisión

- `users.id`: UUID como clave primaria, generado en el backend; sin identidad personal ni credenciales en este primer corte.
- `calendars.id`: UUID como clave primaria; `owner_id` UUID obligatorio, único y FK a `users.id`, con eliminación restringida. Cada cuenta puede tener como máximo una agenda; la existencia de una agenda para toda cuenta verificada requiere el flujo transaccional de A04.
- La consulta de agenda deberá recibir la identidad autenticada del servidor y filtrar por ella. La tabla por sí sola no demuestra aislamiento; se probará la capa autorizadora al existir autenticación real.

## Pruebas mínimas propuestas

1. Dos inserciones concurrentes para un mismo propietario no crean dos agendas (AP1083/AP1084).
2. Las cuentas ficticias tienen agendas diferenciadas y no pueden referenciar un propietario inexistente.
3. Restricciones y autorización de propietario se prueban por separado; consultas sin ámbito quedan prohibidas por el repositorio de backend. Las pruebas de acceso real e IDOR quedan pendientes de A04/API (AP1085–AP1088).
4. Migración en PostgreSQL local aislado, transacción con rollback y restauración de una copia sintética; registrar versión, comandos y resultado. No extrapolar RPO/RTO a producción.

## Contraste con el esquema integrado

En `8534ee3`, el esquema integrado amplía el corte inicial con credenciales,
sesiones, vínculos, citas y recursos asociados. El cuadro registra las
restricciones implementadas y sus límites de verificación.

| Ámbito | Esquema integrado | Control de aislamiento pendiente de demostrar |
|---|---|---|
| Identidad y agenda propia | `User`, `UserCredential` y `AuthSession` separan identidad técnica, credenciales y sesiones. `Calendar.owner_id` es obligatorio y único, con FK restrictiva a `users.id`. El registro crea usuario y agenda en una transacción. | Las restricciones impiden duplicar la agenda y referenciar un propietario inexistente. El servidor debe comprobar sesión, actor y propietario antes de consultar la agenda. |
| Vínculos de asistencia | `OwnerAssistantLink` usa FK restrictivas, unicidad por pareja y CHECK de cuentas distintas y revisión positiva. El trigger conserva la identidad de la pareja y exige un incremento unitario de revisión. `AssistantLinkAudit` registra operaciones por vínculo y actor. | El estado y la revisión vigentes deben comprobarse al autorizar cada operación. La fila del vínculo no acredita un permiso sobre una cita concreta. |
| Citas y relaciones | Las citas con hora y civiles usan FK compuesta `(calendar_id, owner_id)` hacia la agenda. Asignaciones, comentarios y solicitudes de cambio enlazan una cita con su propietario mediante referencias compuestas. | Cada lectura o mutación requiere autorización por recurso. Las referencias preservan coherencia entre filas, mientras que visibilidad, revocación y revisión vigente se comprueban en el backend. |
| Historial y restauración | Las revisiones de comentario heredan el ámbito mediante el comentario padre. Las FK revisadas restringen el borrado de los padres. | Falta demostrar la política residual de retención y purga por relación y la reconciliación de revocaciones, bajas y vencimientos tras restaurar. |

Las comparaciones, los escenarios AP y los resultados de PostgreSQL se registran
en [A03-EVIDENCIA](../operacion/A03-EVIDENCIA.md).

## Correspondencia de Prisma con las migraciones

En `53d9291`, el cliente de Prisma representa las 47 referencias que faltaban
y conserva los nombres de 11 claves foráneas y cuatro índices mediante `map`.
La corrección mantiene las columnas, la nulabilidad, las acciones referenciales
y el ámbito de propietario de la base migrada. No requiere una migración nueva.

PostgreSQL sigue aplicando los `CHECK`, los triggers, los índices parciales o
de expresión y el carácter diferido de `civil_series_current_revision_fkey`.
Este último permite insertar una serie antes de su primera revisión en la
misma transacción. Prisma expone `currentFor` como colección inversa porque
la unicidad física está en el ID de la serie. Ese ID limita la colección a
una fila. Añadir otra clave única compuesta cambiaría el esquema físico.

La comprobación de paridad se ejecuta contra una base creada con
`prisma migrate deploy` y se repite tras restaurar el respaldo. Un resultado
vacío solo cubre los elementos que Prisma compara. El catálogo de PostgreSQL
y las pruebas de transacciones verifican la restricción diferida por separado.

## Pendientes y límites

- Quedan pendientes las decisiones residuales de retención y contratos de API por operación, así como la evidencia de reconciliación y RPO/RTO de G11. La aprobación del modelo no habilita cambios de roles o RLS.
- Cada nueva relación requiere revisar el aislamiento por propietario. Las cuestiones P143–P148 se resuelven individualmente según su alcance.
- Las pruebas se ejecutan solo con datos ficticios en un contenedor local sin exposición pública; credenciales efímeras fuera de Git. Sin despliegue, compras o acceso a infraestructura productiva.
- El ensayo usó Prisma 7.10.1 y PostgreSQL 18.7. La aprobación del modelo físico no sustituye la auditoría de dependencias, scripts, licencias y compatibilidad en ARM64 nativo.

Fuentes: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`, `docs/backend/ESTRUCTURA-Y-TRANSACCIONES.md`, `docs/vigente/01-DOMINIO-Y-DATOS.md`, `docs/gobierno/tareas/A03.md` y `docs/backend/AUTORIZACIONES-PRUEBAS.md`.
