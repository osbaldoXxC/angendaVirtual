# ADR A03 — Persistencia y aislamiento (propuesta)

Estado: PROPUESTA; no habilita migraciones ni implica que las decisiones pendientes estén resueltas.

## Alcance inicial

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

## Pendientes y límites

- Nombres y tipos físicos exactos, representación de estado/identidad, aprovisionamiento de cuenta verificada, rol de base de datos, migraciones, retención y contrato wire requieren revisión antes de cerrar la decisión. RLS es candidata, no reemplazo de autorización ni decisión aprobada.
- Diseñar el aislamiento por propietario para todas las tablas antes de agregar relaciones; no cerrar P143–P148 ni las reglas residuales por inferencia.
- Las pruebas se ejecutan solo con datos ficticios en un contenedor local sin exposición pública; credenciales efímeras fuera de Git. Sin despliegue, compras o acceso a infraestructura productiva.
- Prisma 7.10.1, su cliente y adaptador PostgreSQL y PostgreSQL 18.7 son candidatos sujetos a auditoría completa de dependencias, scripts, licencia, compatibilidad y ARM64 antes de aprobación. No quedan instalados ni fijados por este documento.

Fuentes: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`, `docs/backend/ESTRUCTURA-Y-TRANSACCIONES.md`, `docs/vigente/01-DOMINIO-Y-DATOS.md`, `docs/gobierno/tareas/A03.md` y `docs/backend/AUTORIZACIONES-PRUEBAS.md`.
