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

## Límites y consecuencias

La unicidad sigue ocupada cuando vence hasta que el servicio libere la reserva.
Falta eliminación/recreación transaccional, consumo único, cuotas durables por
identidad y verificación. DELETE+INSERT podría eludir el trigger; no exponer CRUD
directo a clientes. El digest se puede actualizar sin cuota en DB: el servicio
debe impedir rotaciones indebidas. No se afirma que el flujo sea seguro o
completo por estas constraints. El ajuste de cuerpos/propiedad de contraseña
sigue pendiente y no se implementa aquí.

Evidencia: `docs/operacion/A04-REGISTRATION-RESERVATIONS-EVIDENCIA.md`.
