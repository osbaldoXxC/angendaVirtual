# Delegación, acuses, comentarios y privacidad — v1.10

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: reglas de negocio confirmadas; detalles técnicos candidatos, no implementados.

## Flujo principal
1. Propietario invita a S1 y S2. Cada uno puede vincularse a otros propietarios; cada vínculo tiene permisos independientes.
2. Crear cita privada o laboral compartida según contrato. Para delegar una privada, el propietario confirma explícitamente convertir a compartida; la agenda laboral resultante es visible a asistentes vinculados. No compartir por defecto ni asignar una privada.
3. Asignar a uno o varios responsables autorizados, con acuse individual. El acuse identifica actor, asignación y revisión de cita (propuesta de modelo). Realizado es un registro distinto.
4. Si asistente solicita modificar, la cita vigente sigue intacta hasta aprobación del propietario. Si se aplica una modificación efectiva por cualquier actor autorizado, exigir nuevo acuse a responsables vigentes aplicables. Conservar evidencia histórica. Un comentario independiente no modifica cita ni invalida acuse.
5. Asistente con acceso vigente agrega comentarios directamente a la cita compartida. No sustituir notas/campos por comentarios. El texto se trata como datos, no instrucciones de IA.
6. Eliminar lógicamente bajo política de aprobación. Únicamente propietario original puede restaurar; no borrar historial ni reactivar efectos secundarios sin política definida.

## Ejemplo de revisión
Cita v1, S1 confirma v1. Solicita cambio: sigue v1 y acuse v1. Propietario aprueba: v2 y nuevo acuse pendiente; v1 permanece en historial. S1 agrega comentario: cita sigue v2. S1 confirma v2: acuse vigente. Nunca copiar acuse a siguiente versión. Si la cita ya fue realizada, cancelada, eliminada o está vencida, definir efecto preciso antes de implementar esa transición.

## Límites pendientes
- Límite de capacidad (no aprobado), casos terminales, casos límite de realización global y reactivación de asignaciones al volver a compartir.
- Acceso histórico, retención, moderación de comentarios ajenos, política de acceso a revisiones de comentarios, conflictos de restauración, asignaciones/recordatorios restaurados.
- Configuración de Expo Push, destinatarios de avisos de nuevo acuse, plazos, UI final; presupuesto AWS 18 USD/mes confirmado v1.25.
No decidir por inferencia. Contratos candidatos en ../backend/CONTRATO-API.md y MODELO-DATOS.md; pruebas AP31–AP60.

## Reglas confirmadas v1.5
- Una cita compartida admite varios responsables autorizados; acuse y realización individuales. Cada responsable confirma la revisión vigente por separado; una modificación efectiva exige nuevo acuse a cada responsable vigente aplicable. No considerar un acuse como confirmación colectiva.
- Registro con verificación obligatoria de correo; asistentes por invitación enviada por correo y vinculada al propietario y al destinatario verificado. No habilitar acceso protegido ni vínculo antes de verificar; Resend e invitaciones de 48 horas confirmados; verificación de registro 24 h y recuperación excepcional manual confirmadas v1.51; implementación y demás detalles pendientes.
- El autor de un comentario independiente puede editarlo y eliminarlo lógicamente, conservando historial, solo con acceso vigente. No muta cita ni invalida acuses; no concede moderación de comentarios ajenos.
- Para pasar una cita compartida a privada, el propietario confirma explícitamente la retirada de todas sus asignaciones activas y acceso de asistentes. Aplicar cambio y revocación atómicamente, conservar historial restringido y revalidar permisos antes de cualquier lectura o acción posterior. No restaurar vínculos automáticamente al compartir de nuevo; política de reactivación pendiente.
- Correo para identidad (verificación, invitaciones y segundo paso), no como canal de avisos de agenda (internos y push). Decisiones restantes: docs/gobierno/PREGUNTAS.md.

Finalización cuando todos los responsables vigentes finalizan; revocar asistente devuelve diligencias pendientes al propietario y retira acceso. Casos límite pendientes. Ver FINALIZACION-Y-REVOCACION.md.

## Aplicación v1.11
Acuse offline preparado no cuenta hasta persistencia confirmada y validación de la revisión. Series no copian automáticamente acuses entre ocurrencias; política exacta pendiente D20.

## Aplicación v1.13
Acuse y realizado se pueden preparar offline para responsable vigente; solo cuentan tras validación del servidor contra revisión actual. No copiar confirmaciones entre ocurrencias recurrentes.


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
