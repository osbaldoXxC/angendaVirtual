# Delegación con autorización del propietario — v1.4

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

## Confirmado
- Propietarios se registran; asistentes ingresan por invitación y pueden vincularse a varios propietarios con agendas independientes.
- Crear una cita nueva en representación es directo con permiso vigente. Toda modificación de cita existente del propietario por asistente exige aprobación del propietario original, aun si fue creada por el asistente.
- La agenda laboral compartida es visible a su asistente vinculado; eventos privados quedan excluidos. No se concede acceso por tener otra relación o conocer el ID.
- Notificar al propietario mediante buzón interno y push. Cita vigente intacta hasta aprobación y aplicación. Eliminar significa eliminación lógica con historial.

## Matriz de acciones del asistente
| Acción | Política |
|---|---|
| Crear cita nueva en agenda laboral autorizada | Directa |
| Leer agenda laboral compartida | Directa con relación vigente; excluir privadas y eliminadas de la vista activa |
| Confirmar enterado/realizado de su asignación | Directa según estado; registros separados, no edición de cita |
| Editar fecha, hora, título, motivo, lugar, duración, notas, categoría, prioridad u otros campos existentes | Solicitud y aprobación previa |
| Cancelar / pedir eliminación lógica | Solicitud y aprobación previa |
| Reasignar / cambiar responsable o visibilidad | Nunca directo; facultad de solicitar y casos especiales pendientes; conversión privada a compartida exige acción explícita del propietario |
| Agregar comentario independiente | Directo con acceso vigente a la cita compartida; registro separado, sin editar cita |
| Editar/eliminar lógicamente comentario propio | Directo por autor con acceso vigente; historial conservado |
| Privatizar cita compartida | Solo propietario confirma la retirada de asignaciones y acceso; nunca directo por asistente |
| Cambiar permisos, gestionar asistentes, autoaprobar, aprobar por otro | Denegado por defecto |
| Leer evento privado de otro propietario o purgar datos | Denegado |

La regla de toda modificación es exhaustiva, no una lista cerrada de campos. No confundir cambios de registros auxiliares con cambios de la cita. Si existe ambigüedad, bloquear y preguntar. Cancelación y eliminación lógica son distintas: no prometen purga; historial permanece bajo política de acceso; citas eliminadas 90 días antes de purga controlada y auditoría 365 días (v1.30).

## Diseño del flujo (propuesta técnica)
1. Asistente selecciona propietario y evento autorizado; API valida vínculo, acción, datos y versión base. Registra solicitud inmutable, auditoría y outbox durables en transacción sin mutar cita.
2. Propietario original consulta antes/después, solicitante y motivo; decide expresamente. Si la referencia es ambigua o el vínculo no es válido, no crear solicitud.
3. Al aprobar, validar sesión del propietario, permisos actuales de ambas partes, identidad original, pertenencia, visibilidad y versiones. Aplicar cambio y cerrar solicitud en una sola transacción. Conflicto de versión: marcar obsoleta sin mutar y solicitar nueva revisión. Fallo SQL: no anunciar éxito.
4. Rechazo conserva cita. Aviso de resultado al solicitante propuesto; no enviar datos jurídicos sensibles en push. Auditoría registra quién propuso, decidió y aplicó.

Estados candidatos: PENDING → APPLIED, REJECTED, STALE; WITHDRAWN/EXPIRED pendientes de política. No aprobación automática ni estado de aplicación falso. Una solicitud no modifica agenda ni disponibilidad. Nueva edición requiere nueva solicitud. El propietario no puede aprobar en nombre de otro propietario por compartir asistente. Confirmar comando NLU no sustituye aprobación.

Pendientes: ver PREGUNTAS.md; en particular casos terminales, moderación ajena y retención de comentarios, disposición histórica al privatizar, acceso al historial, retención, caducidad y alcance/configuración de push (Expo confirmado).

### Reglas confirmadas añadidas en v1.4
Varios asistentes por propietario, con vínculo independiente por pareja propietario/asistente. Toda modificación efectiva de una cita exige nuevo acuse de sus responsables vigentes cuando el acuse sea aplicable; el acuse previo queda en historial y no acredita la revisión nueva. Una solicitud pendiente/rechazada no modifica la cita ni invalida acuses. Restauración funcional exclusivamente por propietario original, nunca mediante solicitud de asistente. Comentarios nuevos independientes permitidos directamente al asistente con acceso vigente a la cita compartida; no editar cita ni elevar permisos mediante comentario. El propietario debe convertir explícitamente una cita privada en compartida antes de delegarla; no cambiar visibilidad por efecto lateral de asignación. Casos límite no definidos: bloquear la tarea afectada y preguntar. Fuente de verdad: docs/gobierno/DECISIONES.md y docs/producto/DELEGACION-Y-ACUSES.md (rutas desde raíz).

## Reglas confirmadas v1.5
- Una cita compartida admite varios responsables autorizados; acuse y realización individuales. Cada responsable confirma la revisión vigente por separado; una modificación efectiva exige nuevo acuse a cada responsable vigente aplicable. No considerar un acuse como confirmación colectiva.
- Registro con verificación obligatoria de correo; asistentes por invitación enviada por correo y vinculada al propietario y al destinatario verificado. No habilitar acceso protegido ni vínculo antes de verificar; Resend e invitaciones de 48 horas confirmados; verificación de registro 24 h y recuperación excepcional manual confirmadas v1.51; implementación y demás detalles pendientes.
- El autor de un comentario independiente puede editarlo y eliminarlo lógicamente, conservando historial, solo con acceso vigente. No muta cita ni invalida acuses; no concede moderación de comentarios ajenos.
- Para pasar una cita compartida a privada, el propietario confirma explícitamente la retirada de todas sus asignaciones activas y acceso de asistentes. Aplicar cambio y revocación atómicamente, conservar historial restringido y revalidar permisos antes de cualquier lectura o acción posterior. No restaurar vínculos automáticamente al compartir de nuevo; política de reactivación pendiente.
- Correo para identidad (verificación, invitaciones y segundo paso), no como canal de avisos de agenda (internos y push). Decisiones restantes: docs/gobierno/PREGUNTAS.md.

Toda aprobación verifica sesión con 2FA y relación vigente al aplicar. Un solicitante revocado no puede provocar aplicación posterior; cancelación automática de solicitudes pendientes con historial obligatoria. Devolución de diligencias por revocación es acción autorizada del propietario, no bypass del asistente.

## Actualización v1.7
Revocación cancela automáticamente solicitudes pendientes del vínculo revocado, con historial; no reabrir al reinvitar, no revertir resoluciones previas. Aprobación posterior prohibida.

## Aplicación v1.11
Solicitudes preparadas offline se consideran borradores hasta persistencia confirmada. Toda edición de ocurrencia/serie por asistente requiere aprobación con alcance y versión explícitos; tres ámbitos de edición aprobados v1.13; semántica de aplicación pendiente. No permitir bypass por recurrencia o sincronización.

## Aplicación v1.13
Aprobaciones preparadas offline solo por propietario original, pendientes hasta backend; asistente solo propone modificaciones/cancelaciones/eliminaciones y delegación según permisos. Tres ámbitos recurrentes confirmados; no autorizar edición por conflicto resuelto.


## Aplicación v1.14 — decisiones vigentes
- D20: permitir series sin fecha final, con fecha final específica o con número de repeticiones. Son alternativas explícitas; no inferir los valores faltantes. Series indefinidas se consultarán en ventanas acotadas (diseño técnico); no materializar infinito. Conteo de ocurrencias generadas, fecha final inclusiva y elección explícita ante DST confirmados v1.50; excepciones y límites siguen pendientes.
- D20: al modificar una ocurrencia, esa y futuras o toda la serie, preservar las ocurrencias pasadas y realizadas, incluidos sus datos, historial y acuses. Esto incluye una ocurrencia realizada aunque esté fechada en el futuro. Corrección histórica individual solo propietario, auditada y sin reactivar avisos, confirmada v1.50; definición de pasada y otros terminales sigue pendiente. Asistente requiere aprobación previa del propietario para toda modificación de cita existente. Revalidar versiones y alcance efectivo.

## Actualización v1.15 — decisiones vigentes
Toda edición por asistente, incluida categoría o fin opcional, requiere aprobación. Confirmar un cruce no equivale a aprobar una modificación.

## Aplicación v1.16
Ampliar política a administración de categorías solicitada por asistente. Aprobación por propietario del catálogo, con versión y trazabilidad, independiente de modificación de citas. Impedir eliminación si existen citas activas asociadas; permitir retirada con solo históricas preservando referencias (v1.18); definición de actividad y ciclo de vida restante pendientes.

## Actualización v1.19
Modificación de modalidad, lugar, dirección o categorías de cita existente por asistente requiere aprobación. Retirada de catálogo se valida en decisión final contra citas pendientes/en proceso actuales o futuras y nombres únicos por propietario sin distinguir mayúsculas. Restauración de citas solo propietario; conservar categorías históricas retiradas no seleccionables.

## Actualización v1.20 — decisiones vigentes
Confirmación explícita de cualquier mutación NLU antes de originar una solicitud o acción directa. No confundir confirmación del actor con aprobación del propietario. Administración de modalidades no queda autorizada por las reglas del catálogo de categorías.

## Actualización v1.21 — decisiones vigentes
D25: propietario y asistentes con vínculo vigente administran directamente el catálogo personalizado del propietario (alta, edición y retirada), sin solicitud de autorización del catálogo; no altera las reglas de categorías ni la aprobación de toda modificación de cita existente por asistente. Nombres únicos por propietario sin distinguir mayúsculas/minúsculas. Bloquear retirada si hay citas pendientes/en proceso actuales o futuras asociadas; preservar referencias históricas y no permitir nuevas asignaciones de retiradas. Restauración de citas conserva referencia histórica no seleccionable. No modificar masivamente citas existentes por editar catálogo. Fronteras temporales, efectos de renombre, reutilización de nombres retirados de modalidades, límites, administración offline y representación técnica pendientes.
Revalidar vínculo/propietario y referencias activas dentro de una transacción que controle carreras entre alta, asociación y retirada; error genérico si bloqueo por cita privada. Esquema e índices son candidatos, no migración autorizada.

## Actualización v1.22 — decisiones vigentes
Propietario original puede aprobar solicitudes mediante NLU con confirmación explícita por botón/voz. Identificar solicitud única, mostrar cambio, validar y aplicar con reglas existentes; asistente no autoaprueba. Cada propuesta individual vence en 5 minutos.


## Actualización v1.23 — decisiones vigentes
Toda aprobación, incluidas las iniciadas por NLU o preparadas offline, exige reautenticación online por código de correo del propietario original además de la confirmación explícita. El código/comprobante queda ligado a actor, sid, solicitud, acción y revisión; si NLU, también propuesta vigente de 5 minutos. Revalidar y consumir atómicamente con autorización, idempotencia y auditoría. Sin código válido, no mutar. APPROVAL: 3 minutos, mismo formato e intentos LOGIN (8 caracteres sin O0I1 y 5 errores); reenvíos APPROVAL 60 s y 2/15 min por cuenta, sin reiniciar intentos; otros límites P46 pendientes. No extender propuesta. La aprobación offline se prepara, pero requiere intervención del propietario al reconectar; biometría no reemplaza código. Ver docs/backend/SESIONES-Y-REAUTENTICACION.md.

## Actualización v1.24 — decisiones vigentes
- Access Token: 15 minutos desde emisión, validación de firma/claims y sesión vigente. Refresh Token: vida absoluta de 30 días desde emisión inicial de la familia, rotación obligatoria en cada renovación sin extender el vencimiento absoluto; revocación de familia y detección de reutilización. No emitir access con vigencia que sobrepase la autorización de sesión. Mantener cookies HttpOnly/Secure en web, access en RAM y refresh SecureStore en móvil. No confundir con permiso offline de 7 días.
- Sexta sesión: después de completar autenticación obligatoria, mostrar solo sesiones propias elegibles mediante contexto de alta restringido (no sesión de agenda). Exigir selección explícita de una anterior propia; revalidar y revocar su familia y crear la nueva sesión atómicamente bajo control de concurrencia por cuenta. En cancelación o fallo no sustituir sesión; nunca seis activas. Detalles de contexto restringido, expiración y metadatos P47 pendientes.
- APPROVAL: código independiente de LOGIN, 8 caracteres de mayúsculas/números sin O, 0, I, 1, máximo 5 intentos incorrectos por desafío y vigencia de 3 minutos desde emisión. Vincular a propietario original, sesión, acto, solicitud y revisión; si NLU, también propuesta vigente de 5 minutos. No reutilizar ni dictar códigos; no aprobar si cualquiera de los plazos vence. APPROVAL: 60 s entre reenvíos, máximo 2 reenvíos por cuenta en ventana móvil de 15 min, sin reiniciar intentos; vigencia del comprobante y límites adicionales P46 pendientes.

## Actualización v1.25 — decisiones vigentes
- Cambio o recuperación de contraseña: revocar TODAS las sesiones y familias refresh de la cuenta, incluida la actual; invalidar contextos de alta, desafíos/comprobantes y propuestas asociados a sesiones revocadas. Aplicar en transacción o mecanismo atómico equivalente con actualización de credencial; exigir LOGIN completo con código de correo. No modificar vínculos de otros propietarios ni sesiones de otras cuentas. Revalidación online antes de datos/caché/sync; dispositivos offline no reciben revocación instantánea y conservan el límite de 7 días y purga al vencimiento.
- No añadir vencimiento por inactividad online. Mantener access 15 min, refresh absoluto 30 días desde alta con rotación no extensiva, máximo 5 sesiones y revocación efectiva. Última actividad es informativa; no sustituye validación de sesión. No prolongar el plazo offline ni eliminar bloqueo local del dispositivo.
- APPROVAL: espera mínima de 60 s entre emisiones sucesivas por reenvío y máximo 2 reenvíos por cuenta en ventana móvil de 15 min, compartida entre sesiones y solicitudes; mantener 5 intentos erróneos acumulados por desafío. Rotar código, invalidar anterior y mantener TTL de 3 minutos para el nuevo código, sin ampliar propuesta NLU de 5 minutos. No retroceder contadores ni eludir bloqueo por reenvíos concurrentes. LOGIN conserva 120 s y 3/30 min, TTL 10 min. Límite global adicional de altas de desafíos, comprobante y recuperación tras bloqueo pendientes P46.

## Actualización v1.30 — decisiones vigentes
- Auditoría de seguridad y acciones: retención de 365 días, independiente de logs operativos (15 días), respaldo (30 días) e historial NLU (30 días). Minimizar datos, restringir acceso y preservar evidencia durante su ventana; no mantener payloads sensibles innecesarios. Política de excepciones legales, acceso, expiración física y esquema pendientes.
- Cita eliminada lógicamente: conservar 90 días antes de purga controlada desde la eliminación vigente; restauración funcional solo por propietario antes de purga y con autorización/versiones vigentes. La cancelación no activa por sí sola este plazo. No habilitar purga inmediata ni endpoint cliente/NLU de purga. Diseñar proceso interno idempotente, con verificación de estado y antigüedad inmediatamente antes de purgar, control de concurrencia con restauración, evidencia mínima y tratamiento seguro de relaciones. La auditoría 365 días no se borra por cascada. No reintroducir datos purgados mediante backups, caché, búsqueda o sync offline. Alcance de dependencias, referencias/tombstones, conservación legal y ejecución del procedimiento pendientes; no ejecutar jobs destructivos sin autorización. Referencia: `docs/operacion/RETENCION-Y-MONOREPO.md`.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Reasignación: Asistente puede solicitar reasignación a colaboradores autorizados del mismo propietario; ninguna reasignación directa de cita existente. Validar vínculo de solicitante y destino al solicitar y resolver, aprobación previa del propietario original.
- Caducidad: Solicitudes de modificación caducan automáticamente a los 7 días. Diseño contractual: plazo desde creación efectiva en servidor, no desde preparación offline ni última lectura; fecha de vencimiento servidor. Bloquear aplicación al alcanzar vencimiento incluso si job de expiración no corrió; conservar historial. No extender ni revivir solicitudes.
- Retirada: Solicitante puede retirar su propia solicitud mientras pendiente y autorizado; conservar historial, sin cambiar cita. Serializar con aprobación, rechazo, caducidad y revocación.
- Privatización: Historial permanece accesible al propietario; recompartir no reactiva automáticamente acceso a comentarios e historial previamente restringidos. Acceso actual a cita compartida no implica acceso histórico. No borrar historial ni ampliar permisos; tratamiento de nueva concesión explícita y solicitudes históricas sujeto a política pendiente.
