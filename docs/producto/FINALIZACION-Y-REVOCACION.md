# Finalización de citas y revocación de asistentes — v1.10

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** H1 mantiene cierre manual por dueño si no hay responsables. Una corrección conserva el estado terminal. Reabrir solo por acto explícito y auditado del dueño, con nueva revisión y acuses. Al revocar devolver lo pendiente una sola vez y cancelar las solicitudes del vínculo. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: reglas de producto confirmadas; detalles técnicos candidatos.

## Realización colectiva
Cada responsable confirma su propio acuse y realiza su propia diligencia. Una cita con varios responsables se considera realizada cuando todos los responsables vigentes han marcado realizado. Si S1 y S2 están asignados y solo S1 termina, la cita sigue sin finalizar. Al terminar S2, el backend evalúa la regla dentro de una transacción. Los clientes no escriben directamente el estado agregado. No contar responsables de otro propietario, ni acuses como realización. Operaciones repetidas son idempotentes. El propietario no puede dar por realizada por otro mediante la regla agregada.

Propuesta técnica: serializar cambios de asignación y realización por cita, recalcular estado a partir de asignaciones autorizadas, versionar representación agregada sin alterar artificialmente la revisión semántica de la cita por un registro de realización. Mantener histórico de actor, instante y asignación. Confirmado v1.50: cierre manual por propietario sin responsables y corrección histórica individual por propietario auditada sin reactivar avisos. Pendientes otros terminales, reapertura y realizaciones previas tras cambio efectivo. No finalizar por conjunto vacío. Nuevo acuse sigue obligatorio para cambios efectivos de cita.

## Retirar asistente
1. El propietario autenticado y habilitado solicita retirar su relación con S1. Confirmar alcance y mostrar impacto (UX candidata). No exigir reasignación manual antes de revocar.
2. Una transacción valida propietario y relación, marca vínculo revocado, retira privilegios y asignaciones activas de S1; las diligencias pendientes se devuelven al propietario original, conservando historial y demás responsables. Si una diligencia tiene otros responsables, no retirarlos. Si el propietario ya es responsable, evitar duplicar vínculo o perder responsabilidad; detalle de estado y acuse pendiente de contrato.
3. Invalidar permisos, revisiones de agenda/detalle, borradores y caché asociados; bloquear solicitudes del vínculo antiguo. Auditar y emitir señal interna mediante outbox como propuesta. No revocar otras relaciones ni borrar cuenta del asistente.
4. Tras commit, todas las lecturas, 304, mutaciones, deep links, NLU y envíos revalidan vínculo. No mostrar datos antiguos ni permitir que acciones pendientes se ejecuten. Si falla SQL, rollback completo; la operación no se declara realizada.

La revocación no equivale a cancelar la cita. La devolución conserva el compromiso bajo su propietario. Las realizaciones históricas no se eliminan ni se reatribuyen. Cancelar automáticamente solicitudes pendientes con historial. Pendientes: acuse del propietario al recuperar, tratamiento exacto de asignaciones terminales, reingreso, receptor de avisos y plazos. No escogerlos sin aprobación. Ver PREGUNTAS.md, AP61–AP80.

## Actualización v1.7
Incluir cancelación automática con historial de todas las solicitudes pendientes del vínculo en la transacción de revocación. No alterar otros vínculos ni resoluciones anteriores. Bloquear carrera con aprobación.

## Aplicación v1.11
Realización offline es borrador hasta backend. Revocación invalida acciones sincronizadas del vínculo; no prometer borrar un dispositivo desconectado. Regla todos los responsables conservada; alcance por ocurrencia pendiente.

## Aplicación v1.13
Permitir preparar realización offline; no computar cierre hasta aceptar la operación en el servidor. Revocación impide transmitir operaciones del vínculo; purga vencida incluye borradores.


## Aplicación v1.14 — decisiones vigentes
- D20: permitir series sin fecha final, con fecha final específica o con número de repeticiones. Son alternativas explícitas; no inferir los valores faltantes. Series indefinidas se consultarán en ventanas acotadas (diseño técnico); no materializar infinito. Conteo de ocurrencias generadas, fecha final inclusiva y elección explícita ante DST confirmados v1.50; excepciones y límites siguen pendientes.
- D20: al modificar una ocurrencia, esa y futuras o toda la serie, preservar las ocurrencias pasadas y realizadas, incluidos sus datos, historial y acuses. Esto incluye una ocurrencia realizada aunque esté fechada en el futuro. Corrección histórica individual solo propietario, auditada y sin reactivar avisos, confirmada v1.50; definición de pasada y otros terminales sigue pendiente. Asistente requiere aprobación previa del propietario para toda modificación de cita existente. Revalidar versiones y alcance efectivo.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Reasignación: Asistente puede solicitar reasignación a colaboradores autorizados del mismo propietario; ninguna reasignación directa de cita existente. Validar vínculo de solicitante y destino al solicitar y resolver, aprobación previa del propietario original.
- Cierre sin delegación: El propietario marca manualmente realizada la cita sin responsables; nunca finalizar por conjunto vacío ni asignar automáticamente al propietario. Con responsables permanece regla de finalización por todos los responsables vigentes.
- Corrección histórica: Solo propietario puede realizar corrección histórica individual de cita pasada o realizada, con auditoría y sin reactivar recordatorios. No reabrir, alterar realización o editar series por inferencia; conservar revisiones y hechos históricos. Los casos terminales distintos no quedan autorizados por esta regla.
- Restauración: Solo propietario restaura información de cita eliminada antes de purga autorizada (ventana 90 días), sin reactivar automáticamente asignaciones, acuses ni avisos. Preservar histórico y referencias retiradas no seleccionables; no reabrir solicitudes antiguas. Estado exacto restaurado y tratamiento de conflictos quedan pendientes.
- Avisos y responsables: Cancelar avisos de responsables retirados; solicitar confirmación de avisos para nuevos responsables. No encolar ni entregar antes de confirmación del propietario y revalidación. Mantener deduplicación y límites de recordatorios, sin afectar otros destinatarios autorizados.
