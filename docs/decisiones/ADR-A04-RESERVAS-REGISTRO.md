# A04 — almacenamiento aislado de reservas de registro

Estado: decisión técnica del corte local autorizado; flujo de credenciales
bloqueado por decisión de cuerpos HTTP pendiente. No autoriza integración.

## Requisitos ya aprobados

P150 y decisiones explícitas del usuario: local-part exacto, dominio IDNA ASCII
en minúsculas, un desafío activo por identidad, reserva de 24 horas, hasta cinco
intentos; reenvío/rotación no reinician intentos. Repetir registro no cambia
contraseña ni reemplaza desafío. No activar contraseña elegida por tercero.

## Representación física

`registration_reservations` conserva identificador de desafío UUID, identidad,
digest HMAC, contador y fechas. No referencia User ni contiene contraseña,
sesión o marca de cuenta verificada. El helper HMAC existente vincula digest
al UUID y propósito REGISTRATION; la tabla no verifica por sí sola ese vínculo.
Un índice único impide dos filas de la misma identidad; collation C conserva
comparación exacta del local-part. El dominio debe llegar parseado/normalizado:
DB exige no vacío, ASCII y minúsculas, sin decidir sintaxis de buzón.

Constraint fija 24 horas transcurridas desde creación y fechas finitas. Trigger
impide transferir identidad/desafío, prolongar vigencia o reducir intentos al
actualizar. Contador entre cero y cinco y digest hexadecimal de 64 caracteres.
Índice de expiración permite futura limpieza controlada.

`lockLiveRegistrationReservation` selecciona por identidad con FOR UPDATE y
evalúa el reloj servidor después del bloqueo. Excluye vencimiento exacto o
posterior y cinco intentos; rechaza reloj inválido. Es un primitivo interno,
sin respuesta HTTP, consumo de código, creación de cuenta o contraseña.

Actualización técnica `63eed61`: consumed_at registra consumo definitivo dentro
de la transacción del llamador. Es finito, dentro de [creación, vencimiento),
y no se puede limpiar ni sustituir una vez establecido. La consulta de reserva
viva también excluye filas consumidas. `verifyAndConsumeRegistrationCode`
recibe código canónico interno, usa el HMAC existente y captura una sola hora
tras el lock; marca consumo si coincide o incrementa intentos si no. Cinco
fallos impiden aceptar incluso el código correcto. Un error posterior de la
transacción revierte el consumo. No crea cuenta/credencial/sesión; el futuro
servicio debe completar los pasos aprobados de identidad en esa transacción.
Su precondición canónica no fija parser ni normalización de entrada HTTP.

## Límites y consecuencias

`reserveRegistrationIdentity` (código `e5c704d`) ejecuta una transacción propia:
bloquea una reserva existente, toma reloj después del lock y conserva intacta
cualquier reserva vigente, incluso con cinco intentos. A partir de su vencimiento
borra la anterior y crea un nuevo UUID/digest con TTL de 24 h. ON CONFLICT DO
NOTHING resuelve creaciones concurrentes; solo el ganador retorna código interno
después del commit. No entrega ese resultado a HTTP. Si falla, revierte también
el borrado. En el entorno probado el aislamiento es READ COMMITTED.

La unicidad sigue ocupada después de vencer hasta ejecutar esa operación; no hay
job de liberación autónoma. Hay consumo único y cuotas durables de reenvío por identidad;
faltan validación de cuenta existente y flujo completo de verificación. DELETE+INSERT directo podría
eludir el trigger y el primitivo; no exponer CRUD
directo a clientes. El digest se puede actualizar sin cuota en DB: el servicio
debe impedir rotaciones indebidas. No se afirma que el flujo sea seguro o
completo por estas constraints. El ajuste de cuerpos/propiedad de contraseña
sigue pendiente y no se implementa aquí.

Evidencia: `docs/operacion/A04-REGISTRATION-RESERVATIONS-EVIDENCIA.md`.

## Reenvíos aprobados e implementados localmente

Las precisiones aprobadas por el usuario se implementan en
`registration-resend.ts`, `registration-email-dispatch.ts` y
`registration-resend-request.ts`. Cuota y eventos no referencian la reserva:
conservan historial por identidad al reemplazarla. El evento fija desafío/digest
inmutables para descartar un intento obsoleto antes de reclamar proveedor.
El código reenviado tiene caducidad separada, hasta diez minutos sin superar
el desafío original. El código inicial mantiene la política previa aprobada.
No se almacena código plano; un estado de proveedor aceptado no prueba entrega.
Los eventos pendientes/fallidos conservan cuota; retención y reconciliación de
eventos para producción siguen pendientes de su política, sin purga implícita.
Evidencia: `docs/operacion/A04-REGISTRATION-RESEND-EVIDENCIA.md`.
