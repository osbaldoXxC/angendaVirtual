# Revisión pendiente de etiquetas débiles de validación

Diagnóstico por patrones de las 139 filas de validación reservadas. El informe JSON asociado contiene identificadores, huellas de cada fila original y posiciones de las señales; no modifica etiquetas ni constituye revisión humana. Los patrones no cubren todos los posibles errores.

Se detectaron 14 casos de actualización con referencia y título nuevo sin cobertura de etiqueta, y nueve consultas de disponibilidad con una etiqueta de hora que solo cubre parte de una expresión más larga. El patrón de hora también se aplicó a creación de citas y no produjo señales en esas filas; esto no demuestra ausencia de otros errores.

Ejemplos ficticios ilustrativos, distintos de los textos examinados:

- «Cambia el título de la charla del 5 de mayo de 2029 a «nuevo nombre»»: si solo se etiqueta la fecha, revisar la referencia a la cita y el texto del título nuevo.
- «Revisa para mañana a las 9 y 45 de la mañana»: si `TIME` termina en «a las 9», revisar el alcance literal completo de la hora.

Decisiones pendientes del propietario: confirmar si cada señal corresponde a una omisión o un límite incompleto, determinar los límites literales aplicables y decidir si el título nuevo corresponde a `CHANGE` o `EVENT_TITLE` según el contrato semántico. No se ha elegido ninguna alternativa ni aprobado cambio alguno. La revisión y cualquier eventual modificación del conjunto reservado requieren su proceso y autorización correspondientes.
