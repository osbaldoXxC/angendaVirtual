# D19/D20 — Citas sin hora, día completo y recurrencias

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** H2 conserva la fecha civil y la zona. Expandir por ventanas acotadas. Ajustar al último día válido y recuperar el nominal, incluido el 29 de febrero. Intersectar día semanal tras ajustar y deduplicar antes de contar. La cancelación posterior no descuenta una generación. Conservar iniciadas o realizadas. Ante DST ambiguo solicitar elección y ante hora inexistente pedir una válida. Prevalece sobre cualquier antecedente incompatible de este archivo.

## Contrato local de series civiles de T-010

En el laboratorio HTTP protegido por T-032, el titular guarda la plantilla y la regla del borrador con una zona IANA explícita en `rule.timeZone`. Los borradores heredados sin zona siguen siendo legibles y requieren completarla antes de activar. La fecha civil no se desplaza al viajar. Una fecha sin hora permanece sin duración. Un día completo usa fin exclusivo y está ocupado por defecto. El servidor ordinario no monta la operación de serie.

El titular envía `POST /api/v1/civil-series-drafts/:id/series` con `operation`, `requestKey` UUID, `baseVersion` y `confirmed: true`. La primera petición devuelve 409 con `SERIES_CONFIRMATION_REQUIRED`, cantidades afectadas, preservadas y de cruces, primer ordinal y `confirmationToken`. El cliente presenta el impacto y solo tras confirmación explícita repite la misma petición añadiendo ese token. Si cambia el conjunto relevante se exige otra revisión. El éxito devuelve 200 y `revision`. La repetición exacta recupera el resultado y la reutilización de clave para otro contenido se rechaza. Una versión obsoleta devuelve 412. Una cuenta ajena recibe 404.

| Operación | Alcance de la petición |
| --- | --- |
| `ACTIVATE` | Versión del borrador, `untilExclusive` y `limit`. Crea la primera revisión y ventana. Conserva su ID como identidad de serie. Una vez activado, el registro de origen queda fuera de las operaciones de borradores. |
| `EXTEND` | Versión de serie, `untilExclusive` y `limit`. Continúa desde el siguiente ordinal, sin descontar cancelaciones ni duplicar una excepción movida. Respeta el conteo o fecha final inclusiva de la regla. |
| `EDIT` | Versión de serie, `scope` con `kind` igual a `ONE`, `FROM` o `ALL`. Los dos primeros llevan `ordinal` desde cero. En `changes` indicar título, motivo o lugar mediante `title`, `reason` o `place`. Solo FROM y ALL cambian la plantilla futura. |

Se preservan las ocurrencias iniciadas en la zona guardada y las realizadas, incluso futuras. Una excepción individual de fecha conserva el ordinal y la fecha nominal. Las ediciones de serie no copian acuses ni generan envíos. La función de anclaje de un aviso solicita hora y desplazamiento válidos para ese día y zona, distingue una hora repetida y marca una hora vencida. La programación y entrega se validan en A06.

El ensayo acota cada ventana a 1000 ocurrencias y la exploración pura a 10 000 pasos. Si el ámbito materializado de una edición o los cruces exceden 1000, se rechaza la operación completa. El laboratorio tampoco genera retroactivamente ventanas vencidas. Estas cotas son de ensayo. Las reglas persistidas admiten frecuencia diaria, semanal, mensual o anual con intervalo. La selección mensual de varios días y su filtro semanal se prueban como cálculo separado. Los clientes deben mantener el tratamiento conservador de cruces de citas antiguas sin zona. G11 operativo e integración de clientes se verifican por separado.

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: capacidades confirmadas; contrato técnico candidato, P25–P26 y P29/P32 pendientes en detalles; decisiones v1.15 vigentes.

## Representación candidata (no migración)
- TIMED: instante inicio UTC y zona IANA, fin opcional validado. Preserva instante al viajar.
- DATE_ONLY: fecha civil YYYY-MM-DD, sin hora inventada ni instante UTC ficticio. No inferir duración.
- ALL_DAY: fecha civil, semántica de rango inicio inclusivo y fin exclusivo confirmada v1.50. No convertir en cita a medianoche ni desplazar fecha por visualización de zona. Disponibilidad configurable por evento (ocupado/disponible) y eventos de varios días permitidos. Extremos inicio inclusivo/fin exclusivo y ocupado por defecto confirmados v1.50; zona de referencia y representación pendientes.
- API discrimina por tipo, valida combinaciones mutuamente excluyentes y consulta rangos civiles o instantes según corresponda. No usar starts_at obligatorio para todos. Confirmación muestra tipo, fecha y zona aplicable. Avisos de citas sin hora requieren hora individual solicitada explícitamente; no programar a medianoche por defecto.

## Recurrencia candidata
Frecuencias diarias, semanales, mensuales, anuales y personalizadas confirmadas. Evaluar RFC 5545 (RRULE, DTSTART, EXDATE, RDATE, RECURRENCE-ID) para representar series, excepciones y ocurrencias con identificador estable. No asumir soporte de todas sus combinaciones. Acotar expansión y paginación, evitar materialización infinita. Definir límite de horizonte y cantidad antes de implementar. Día nominal inexistente: usar último día del mes y conservar día nominal para meses siguientes (confirmado v1.15). Resolver combinaciones personalizadas, DST, semántica de extremos y reglas de zona con el usuario. RFC 5545 omite fechas inválidas en su expansión estándar; la política de ajuste exige una extensión de dominio explícita, no confiar en expansión RRULE sin adaptar. Tipos de finalización confirmados: sin fecha final, fecha específica o número de repeticiones. No desplazar horas automáticamente por viaje del usuario.

Propuesta para evaluación: serie con revisión, ocurrencia con identidad y revisión propias, excepciones con referencia original; historial no se pierde al mover una ocurrencia. Edición confirmada: una ocurrencia, esa y las futuras, o toda la serie; semántica de cambios y excepciones pendiente. Toda modificación de citas existentes por asistente requiere autorización del propietario original, incluida edición de serie, excepción o cancelación; definir alcance exacto en solicitud, no aplicar cambios parciales. Acuses y realización deben preservar identidad de ocurrencia/revisión; no copiar acuse a ocurrencia nueva por inferencia. Privacidad y delegaciones se revalidan por ámbito; no exponer una privada a través de expansión. Recordatorios conservan límites y deduplicación por cita/destinatario; política por ocurrencia y tratamiento de cambios/avisos pasados pendiente.

## Pruebas
Separar fecha civil de UTC; cambio de zona; fin inválido; consulta de fecha sin hora; último día del mes; DST; bisiesto; expansión enorme; duplicados; excepción movida; permisos, acuses y recordatorios de serie; sincronización offline en conflicto. No implementar operaciones con semántica pendiente.
Referencia: https://www.rfc-editor.org/rfc/rfc5545.html

- Recurrencias: permitir edición de una ocurrencia, de la seleccionada y las futuras, o de toda la serie. Alcance explícito y versiones revalidadas; no aplicar cambios parciales ni ampliar permisos. Las modificaciones de serie preservan todas las ocurrencias pasadas y realizadas; quedan pendientes otros estados terminales, excepciones, DST, límites y acuses de serie.
- Para cada recordatorio de cita sin hora específica solicitar hora individual explícita; no inventar medianoche ni usar un valor general como sustituto. Mantener límites de recordatorios y permisos aprobados; semántica de día completo, zona efectiva y relación exacta entre fecha, hora y offsets pendientes. Ver D18–D20 y P23–P26.


## Aplicación v1.14 — decisiones vigentes
- D20: permitir series sin fecha final, con fecha final específica o con número de repeticiones. Son alternativas explícitas; no inferir los valores faltantes. Series indefinidas se consultarán en ventanas acotadas (diseño técnico); no materializar infinito. Conteo de ocurrencias generadas, fecha final inclusiva y elección explícita ante DST confirmados v1.50; excepciones y límites siguen pendientes.
- D20: al modificar una ocurrencia, esa y futuras o toda la serie, preservar las ocurrencias pasadas y realizadas, incluidos sus datos, historial y acuses. Esto incluye una ocurrencia realizada aunque esté fechada en el futuro. Corrección histórica individual solo propietario, auditada y sin reactivar avisos, confirmada v1.50; definición de pasada y otros terminales sigue pendiente. Asistente requiere aprobación previa del propietario para toda modificación de cita existente. Revalidar versiones y alcance efectivo.
- D19: evento de día completo tiene disponibilidad configurable por evento: ocupado o disponible. Solo ocupado bloquea la disponibilidad según el rango aplicable; no revelar datos privados a través de consultas de disponibilidad. Ocupado por defecto y extremos inicio inclusivo/fin exclusivo confirmados v1.50; detalles de representación pendientes. Disponibilidad privada visible exclusivamente como horario ocupado sin detalles (v1.16).
- D19: permitir eventos de varios días con o sin horario según su tipo; representar fecha civil sin hora inventada o intervalo temporal con zona según corresponda. No imponer duración ni convertir tipos automáticamente; extremos, consultas de solapamiento y regla de recordatorios multidía pendientes. Para citas sin hora se exige hora individual de recordatorio como ya se confirmó.

## Actualización v1.15 — decisiones vigentes
- D19: citas TIMED con inicio obligatorio y fin opcional. Si se informa fin, validar que sea posterior al inicio; sin fin, no inventar duración. DATE_ONLY y ALL_DAY conservan su semántica civil.
- D21: cruces de horario generan advertencia y requieren confirmación explícita para continuar, no bloqueo definitivo. Revalidar al guardar, aprobar y sincronizar; si cambia el conflicto, solicitar confirmación renovada. Una confirmación de cruce no sustituye la aprobación del propietario. Sin fin: advertir coincidencia de inicio o cuando ese inicio cae dentro de otro intervalo conocido; no inferir duración. Citas sin hora, extremos, alcance de comparación y tratamiento de avisos siguen pendientes. Disponibilidad privada: solo horario ocupado, sin detalles.
- D20: ante día nominal inexistente en el mes de una recurrencia, usar el último día de ese mes, conservando el día nominal original para futuras ocurrencias. Ejemplo 31 enero → 28/29 febrero → 31 marzo. Mantener histórico protegido, permisos y alcance de serie. DST y detalles de expansión permanecen pendientes.

## Aplicación v1.16
Para TIMED sin fin: igualdad de inicios o inicio dentro de intervalo conocido genera aviso sin duración supuesta. Extremos y ocupación puntual privada pendientes; mostrar solo horario ocupado sin detalles.

## Actualización v1.19
Visualizar hora en 12 h AM/PM, sin modificar el instante UTC ni la semántica de fecha civil. Para retirar categorías, actividad solo pendiente/en proceso actual o futura; frontera temporal por tipo y series indefinidas pendientes. No modificar ocurrencias pasadas o realizadas al editar series.

## Actualización v1.20 — decisiones vigentes
Toda modificación recurrente mediante NLU requiere confirmación explícita del alcance y propuesta, y aprobación del propietario cuando la solicita asistente. No interpretar comandos offline. Defaults y condiciones de modalidad aplican también a ocurrencias nuevas sin alterar historia.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Corrección histórica: Solo propietario puede realizar corrección histórica individual de cita pasada o realizada, con auditoría y sin reactivar recordatorios. No reabrir, alterar realización o editar series por inferencia; conservar revisiones y hechos históricos. Los casos terminales distintos no quedan autorizados por esta regla.
- Intervalos: Inicio inclusivo, fin exclusivo; fecha final de recurrencia inclusiva; contar ocurrencias generadas. Citas sin fin siguen sin duración inventada, sin hora conservan fecha civil. Mantener regla de último día del mes y preservación de ocurrencias pasadas/realizadas en cambios de serie. Conteo de excepciones y combinaciones personalizadas por cerrar.
- DST: Hora ambigua o inexistente por cambio de horario: pedir elección explícita de instante/offset válido o nueva hora válida; no desplazar ni elegir automáticamente. No crear ocurrencia inválida ni ejecutar mutación con ambigüedad no resuelta.
- Día completo: Ocupado por defecto, modificable por cita; conservar disponibilidad privada sin detalles.
- Rango offline: Solo móvil: incluir citas autorizadas que se superpongan a últimos 30/próximos 90 días usando zona efectiva del usuario. Extremos de intervalo [inicio, fin); fecha civil no se transforma en hora ficticia; política exacta de inclusión del día de referencia pendiente si no se deduce del contrato. No descargar privadas ajenas; revalidar al reconectar.
