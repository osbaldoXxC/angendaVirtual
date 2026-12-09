# Eliminación lógica e historial — v1.4

Implementación local sin validar: cierre manual, cancelación, eliminación lógica
y restauración responden `write-unavailable` (HTTP 503) tras comprobar sesión y
propiedad. Permanecen bloqueados hasta integrar las autoridades transaccionales
de responsables y efectos aplicables; la restauración también requiere resolver
su estado y conflictos pendientes. No se infiere que falten relaciones o avisos
porque sus modelos aún no estén integrados. Este bloqueo no modifica el requisito.

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

**Confirmado:** eliminar de la agenda activa conservando historial. Asistente solicita aprobación del propietario original antes de efectuar eliminación. Purga controlada tras 90 días desde eliminación lógica confirmada v1.30; no purga inmediata ni restauración implícita. Restauración funcional exclusivamente por propietario original.

## Diseño candidato
- Distinguir cancelación (estado de compromiso cancelado) y eliminación lógica (fuera de agenda activa). `deleted_at`, `deleted_by`, `version` y referencia de solicitud aprobada cuando corresponda; registrar actor solicitante y decisor en auditoría. Nombres/tipos son candidatos.
- Solicitud pendiente conserva evento original; propietario aprueba y backend verifica versión, estado y permisos actuales. En transacción: estado lógico, auditoría, revisión de agenda/permisos afectada y outbox. Duplicado idempotente; conflicto o fallo no aplica. El propietario puede iniciar eliminación lógica autorizada de su propia cita.
- Consultas activas, disponibilidad, recordatorios futuros y NLU excluyen eliminados; cancelar entregas pendientes cuando corresponda según política de notificaciones. No usar DELETE SQL ni cascadas destructivas para esta operación. Historial se conserva con acceso restringido; restauración de la propia cita autorizada únicamente al propietario; contrato y detalles de interfaz pendientes. No crear endpoint de purga directa para clientes; proceso interno controlado sujeto a diseño y autorización.
- Backups cifrados y restauración técnica no deben reactivar registros lógicamente eliminados por accidente; probar reconciliación. Retención de citas eliminadas 90 días y auditoría 365 días confirmadas v1.30; solicitudes legales de supresión, acceso al historial y comportamiento detallado de restauración pendientes. No prometer conservación infinita.

## Aceptación (no ejecutada)
Solicitud/rechazo: evento permanece; aprobación: desaparece de agenda activa, persiste historial y ETag cambia; no acceso por ID directo ni NLU como evento activo. Doble aprobación no duplica; propietario distinto no puede autorizar. No ejecutar purga inmediata, por cascade ni por instrucción de IA; únicamente proceso controlado tras 90 días conforme v1.30, pendiente de diseño y autorización de ejecución.

Restauración candidata: verificar propietario original autenticado, estado eliminado y versión; aplicar cambio lógico, historial y revisión en transacción, sin borrar evidencia de eliminación anterior. No admitir solicitudes de restauración por asistentes. No decidir automáticamente sobre cancelación, horario vencido, asignaciones, acuses o recordatorios previos: casos pendientes requieren ADR. No reactivar avisos u obligaciones por efecto lateral no aprobado.

## Aplicación v1.11
No aceptar restauración desde cola de asistente. Cambios de eliminación/restauración y series revalidan versión; política de restauración, ocurrencias y avisos sigue pendiente.

## Actualización v1.19
El propietario puede restaurar una cita conservando sus categorías retiradas como históricas no seleccionables; no reactivar el catálogo ni borrar asociaciones. Aplicar permisos y versión vigente. Resolver otros estados/recordatorios de restauración según pendientes.

## Actualización v1.30 — decisiones vigentes
- Auditoría de seguridad y acciones: retención de 365 días, independiente de logs operativos (15 días), respaldo (30 días) e historial NLU (30 días). Minimizar datos, restringir acceso y preservar evidencia durante su ventana; no mantener payloads sensibles innecesarios. Política de excepciones legales, acceso, expiración física y esquema pendientes.
- Cita eliminada lógicamente: conservar 90 días antes de purga controlada desde la eliminación vigente; restauración funcional solo por propietario antes de purga y con autorización/versiones vigentes. La cancelación no activa por sí sola este plazo. No habilitar purga inmediata ni endpoint cliente/NLU de purga. Diseñar proceso interno idempotente, con verificación de estado y antigüedad inmediatamente antes de purgar, control de concurrencia con restauración, evidencia mínima y tratamiento seguro de relaciones. La auditoría 365 días no se borra por cascada. No reintroducir datos purgados mediante backups, caché, búsqueda o sync offline. Alcance de dependencias, referencias/tombstones, conservación legal y ejecución del procedimiento pendientes; no ejecutar jobs destructivos sin autorización. Referencia: `docs/operacion/RETENCION-Y-MONOREPO.md`.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Corrección histórica: Solo propietario puede realizar corrección histórica individual de cita pasada o realizada, con auditoría y sin reactivar recordatorios. No reabrir, alterar realización o editar series por inferencia; conservar revisiones y hechos históricos. Los casos terminales distintos no quedan autorizados por esta regla.
- Restauración: Solo propietario restaura información de cita eliminada antes de purga autorizada (ventana 90 días), sin reactivar automáticamente asignaciones, acuses ni avisos. Preservar histórico y referencias retiradas no seleccionables; no reabrir solicitudes antiguas. Estado exacto restaurado y tratamiento de conflictos quedan pendientes.
- Privatización: Historial permanece accesible al propietario; recompartir no reactiva automáticamente acceso a comentarios e historial previamente restringidos. Acceso actual a cita compartida no implica acceso histórico. No borrar historial ni ampliar permisos; tratamiento de nueva concesión explícita y solicitudes históricas sujeto a política pendiente.

## Actualización v1.51 — seguridad y privacidad
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Eliminación de cuenta: Permitir solicitud con reautenticación, eliminación controlada respetando obligaciones de conservación y relaciones con otros propietarios. Solicitud no equivale a borrado inmediato ni autoriza cascada sobre datos ajenos. Diseñar estado, verificación del alcance, revocación, desvinculación, cancelación/avisos, conservación justificada y reconciliación de backups antes de ejecutar. Plazos y reglas exactas de cada relación pendientes.
- Retención de relaciones de cita: Conservar comentarios, solicitudes y acuses mientras exista la cita y aplicar purga asociada, salvo obligación de conservación justificada. Incluye fase de eliminación lógica 90 días y no modifica caducidad de solicitud 7 días ni auditoría 365 días. Separar conservación legal restringida de contenido operativo; definir evidencia, autoridad, alcance, plazo y eliminación final. No borrar evidencia de otros propietarios arbitrariamente.
- Historial NLU: 30 días individuales desde creación servidor de cada mensaje; nuevas interacciones, títulos y edición no extienden plazo. Conservar eliminación anticipada individual/conversación o total y prohibición de exportación; no devolver mensajes vencidos aunque job no corra. No rehidratar contexto, títulos o derivados a partir de historial expirado; limpieza de referencias y backups pendiente de diseño.
