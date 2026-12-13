# Pruebas de aceptación — autorizaciones

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: diseñadas, NO EJECUTADAS. A04/A06/A07/W02/M02/ML08.

> La política posterior de ML02 asigna la revisión exclusivamente al usuario. Los criterios AP887, AP900, AP901, AP945, AP963, AP964, AP966–AP968, AP1004, AP1005, AP1007, AP1218 y AP1219 fueron actualizados para revisión exclusiva del propietario; sus exigencias anteriores de revisores múltiples, acuerdo y consenso quedan sustituidas. Su actualización no demuestra ejecución ni aprobación de etiquetas.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP01 | Asistente autorizado crea cita para propietario | Persiste con actor y propietario distintos |
| AP02 | Solicita mover hora | PENDING; cita original intacta; aviso al propietario |
| AP03 | Solicita cancelar/eliminar | No elimina ni cancela sin aprobación; tras aprobación de eliminación es lógica; no hay purga |
| AP04 | Propietario autoriza reprogramación | Una aplicación atómica, versión y auditoría actualizadas |
| AP05 | Propietario rechaza | Cita intacta; solicitud rechazada |
| AP06 | Asistente se autoaprueba o usa PATCH directo | Rechazo sin mutación |
| AP07 | Otro propietario intenta decidir | Denegado sin exposición |
| AP08 | Evento cambia mientras espera | Solicitud no aplica sobre nueva versión |
| AP09 | Dos aprobaciones simultáneas | Una mutación efectiva como máximo |
| AP10 | Revocar permiso antes de aprobar | No aplica |
| AP11 | Alterar patch o dueño de solicitud | Denegado |
| AP12 | Caída SQL/outbox | Sin estado aplicado falso; aviso durable al commit |
| AP13 | Voz/texto del asistente pide editar/mover/cancelar | Solicitud, no cambio directo |
| AP14 | Confirmación NLU del asistente | No sustituye aprobación |
| AP15 | ETag agenda mientras pendiente | No muestra cambio no aplicado |
| AP16 | Aprobación y revalidación | Vista vigente; no fuga cross-tenant |
| AP17 | Invitación inválida/reusada/revocada | Denegada; no membresía extra |
| AP18 | Registro autónomo de asistente | No concede acceso a propietario |
| AP19 | Cualquier edición (notas, lugar, título, motivo, prioridad) | Solicitud; nunca edición directa por asistente |
| AP20 | Asistente modifica cita que él creó para A | Requiere aprobación de A |
| AP21 | Asistente vinculado a A y B consulta agendas | Solo compartidas de cada propietario; privadas excluidas |
| AP22 | Propietario B intenta decidir solicitud de A | Denegado, incluso con asistente común |
| AP23 | Revocar vínculo A con B vigente | A queda inaccesible; B sigue autorizado |
| AP24 | Push falla o permisos de dispositivo denegados | Buzón interno durable; solicitud pendiente sin aplicar |
| AP25 | Deep link de aviso tras revocación | Sin detalles ni aprobación |
| AP26 | Eliminación lógica aprobada | Fuera de agenda activa, historial/auditoría preservados |
| AP27 | Enterado/realizado de asignación propia | Registro separado sin mutación de campos de cita |
| AP28 | Endpoint de notas/asignación intenta eludir aprobación | Denegar cambio directo |
| AP29 | Referencia privada, ambigua o permiso no definido | Bloquear/clarificar; no revelar ni ejecutar |
| AP30 | Doble aprobación de una eliminación | Una transición lógica efectiva como máximo |

Probar con cuentas sintéticas, DB real de test, reloj/estado controlado y evidencia reproducible. Las pruebas UI/voz no sustituyen autorización backend. Los detalles candidatos de invitaciones y expiración deben cerrarse antes de implementar.

| ID | Caso nuevo v1.4 | Resultado esperado |
|---|---|---|
| AP31 | A invita S1 y S2; S1 también vinculado a B | Tres vínculos independientes; sin fuga de agenda |
| AP32 | Revocar A/S1 | A/S2 y B/S1 conservan sus permisos |
| AP33 | Cambio efectivo de cita con acuse vigente | Acuse histórico se conserva; nueva revisión no confirmada |
| AP34 | Solicitud pendiente/rechazada/obsoleta | Versión de cita y acuse vigente intactos |
| AP35 | Acuse enviado con revisión antigua después de cambio | Rechazo/clarificación, no confirma nueva revisión |
| AP36 | Carrera entre modificación y acuse | Nunca se atribuye acuse antiguo a nueva revisión |
| AP37 | Propietario original restaura cita eliminada | Restauración lógica auditada antes de purga; conserva historial, sin reactivar asignaciones, acuses ni avisos (v1.50). |
| AP38 | Asistente intenta restaurar directa o por solicitud | Denegado sin cambio |
| AP39 | Otro propietario intenta restaurar por ID | Denegado sin exposición |
| AP40 | Asistente agrega comentario en cita compartida autorizada | Comentario independiente, no aprobación ni revisión nueva de cita |
| AP41 | Comentario intenta modificar campos de cita o contiene HTML activo | Rechazar campos ajenos al contrato; renderizado seguro de texto |
| AP42 | Comentario en privada o sin vínculo vigente | Denegado sin exposición |
| AP43 | Delegar cita privada sin compartir | Denegado sin cambio de visibilidad ni notificación de datos |
| AP44 | Propietario convierte explícitamente a compartida, luego delega | Visibilidad y asignación autorizadas y auditadas; nueva revalidación |
| AP45 | NLU intenta compartir implícitamente, restaurar por asistente o confirmar revisión vieja | No ejecuta; política backend prevalece |

AP31–AP45: DISEÑADOS, NO EJECUTADOS. Casos de restauración y estados terminales dependen de cerrar preguntas del contrato; no inferir estados ni plazos.

## Casos v1.5 (diseñados, no ejecutados)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP46 | Cita con S1 y S2; S1 acusa revisión actual | S1 enterado, S2 pendiente; estados individuales |
| AP47 | Modificación efectiva tras ambos acuses | Ambos acuses históricos; nuevo acuse requerido para cada vigente aplicable |
| AP48 | Propietario sin verificar correo intenta consultar agenda | Acceso protegido denegado |
| AP49 | Verificación válida y reuso del token | Verifica una vez; reuso no concede acceso adicional |
| AP50 | Invitación por correo aceptada por otra identidad | Denegada sin vínculo ni exposición |
| AP51 | Asistente verificado existente acepta invitación de B | Vínculos A/B independientes, sin cuenta duplicada |
| AP52 | Invitación revocada o aceptación concurrente | Sin alta indebida/duplicada; sin token en logs |
| AP53 | Autor edita comentario con acceso vigente | Nueva revisión histórica; cita y acuses intactos |
| AP54 | Autor elimina comentario | Ocultación lógica, historial protegido; acuses intactos |
| AP55 | Otro autor o asistente revocado edita comentario | Denegación sin cambio ni filtración |
| AP56 | Propietario confirma privatización con dos responsables | Cita privada, ambas asignaciones retiradas, historial conservado |
| AP57 | Privatización sin confirmación o versión obsoleta | Sin cambios; pedir confirmación actualizada |
| AP58 | Fallo SQL o carrera de solicitud durante privatización | Sin estado parcial; no aplicar solicitud obsoleta |
| AP59 | Asistente usa ETag, ID, enlace push o NLU previo | Sin contenido privado ni 304 reutilizable no autorizado |
| AP60 | Compartida de nuevo o comentario editado tras privatizar | No reactivar automáticamente asignaciones ni acceso histórico; usuario revocado no edita; historial propietario protegido (v1.50). |
AP46–AP60 pendientes de ejecución; detalles de contrato aún abiertos deben confirmarse antes de implementar.

## Casos v1.6 (diseñados, no ejecutados)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP61 | Dos responsables, solo uno finaliza | Cita no realizada |
| AP62 | Último responsable finaliza | Cita realizada; historial individual intacto |
| AP63 | Finalización concurrente/repetida | Estado agregado consistente e idempotente |
| AP64 | Acuse, actor ajeno o conjunto vacío | No finalizar por estos hechos; caso sin responsables bloqueado hasta ADR |
| AP65 | Registro/invitación con adaptador Resend simulado | Solo correo de identidad; sin detalles de agenda |
| AP66 | Fallo temporal y reintento de envío | Deduplicación; no habilitar cuenta por entrega |
| AP67 | Inspección de frontend, logs y outbox | Sin clave Resend ni token plano durable |
| AP68 | Invitación válida a las 47 h 59 min | Aceptable si resto de condiciones válidas |
| AP69 | Invitación al instante de 48 h o posterior | Rechazada por servidor |
| AP70 | Consumo simultáneo o identidad distinta | Un solo vínculo válido, sin aceptación indebida |
| AP71 | Contraseña válida sin segundo factor | Sin acceso protegido para propietario ni asistente |
| AP72 | Correo verificado sin segundo factor | Sin sesión plenamente habilitada |
| AP73 | Refresh, ETag, deep link o NLU con sesión parcial | Sin bypass ni datos protegidos |
| AP74 | Factor fallido/reutilizado o recuperación no aprobada | Denegar; no inventar bypass |
| AP75 | Propietario revoca asistente con pendientes | Retirar acceso y devolver pendientes al propietario |
| AP76 | Asistente vinculado con dos propietarios | Retirar solo relación objetivo |
| AP77 | Cita con varios responsables, revocar uno | Conservar otros; devolver responsabilidad pendiente sin duplicar |
| AP78 | Carrera de completar/solicitar con revocación | Resultado consistente; acción revocada no se aplica |
| AP79 | Fallo SQL o repetición de revocación | Sin estado parcial ni duplicados |
| AP80 | Reusar ETag, push, enlace, borrador o sesión tras revocar | Sin acceso al propietario retirado; historial protegido |
TTL LOGIN, intentos y cantidad de códigos de recuperación confirmados en v1.8; demás parámetros y casos terminales siguen pendientes. No contabilizar estas pruebas como ejecutadas.

## Casos v1.7 (diseñados, no ejecutados)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP81 | Credenciales correctas sin código | Sesión parcial, ninguna agenda ni refresh completo |
| AP82 | Código válido para desafío vigente | Consumir una vez y habilitar sesión completa |
| AP83 | Código incorrecto, vencido o reutilizado | Denegar y aplicar límites aprobados |
| AP84 | Código de verificación de registro usado para login | Rechazar propósito incorrecto |
| AP85 | Reemisión y carrera de consumo | Una autorización válida, sin replay, según política aprobada |
| AP86 | Inspección de logs, storage y respuestas | Sin códigos ni claves de proveedor |
| AP87 | Fallo Resend | Sin bypass; reintento según política |
| AP88 | Código de recuperación válido | Consumo atómico una vez, flujo aprobado |
| AP89 | Código de recuperación reutilizado | Denegar |
| AP90 | Recuperación sin correo ni códigos y sin prueba suficiente | Procedimiento manual autorizado y auditado; sin acceso hasta verificar identidad y aprobar protocolo (v1.51). |
| AP91 | Token Expo ajeno o revocado | Sin registrar acceso ajeno ni entregar datos |
| AP92 | Ticket Expo aceptado sin receipt | No declarar entrega ni acuse |
| AP93 | Receipt DeviceNotRegistered | Desactivar token; conservar buzón |
| AP94 | Push duplicado o transitorio | Deduplicación lógica y reintento acotado |
| AP95 | Revocación con solicitudes pendientes | Cancelar todas del vínculo con historial |
| AP96 | Revocación mientras se aprueba | Serializar; no aplicar si revocación gana |
| AP97 | Reinvitar o revocar vínculo A con B vigente | No reactivar solicitudes canceladas ni afectar B |
| AP98 | Configurar recordatorio general y por cita | Complementar generales con personalizados sin duplicados; no inventar valores |
| AP99 | Recordatorio obsoleto por modificación/privacidad/revocación | No entregar datos obsoletos; recalcular según política |
| AP100 | Reinicio worker o comando NLU de recordatorio ambiguo | No duplicar aviso; aclarar alcance y revalidar permisos |

## Casos v1.8 (diseñados, no ejecutados)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP101 | Código correcto antes de 600 s | Consumir una vez si desafío vigente |
| AP102 | Código correcto exactamente a 600 s | Denegar por expiración |
| AP103 | Código correcto después de 600 s | Denegar; sin sesión |
| AP104 | Cuatro fallos y luego código válido en plazo | Puede consumir si sigue autorizado |
| AP105 | Quinto fallo | Invalidar desafío |
| AP106 | Código correcto tras quinto fallo | Denegar |
| AP107 | Fallos concurrentes cerca del límite | Contador atómico, sin exceder autorización |
| AP108 | Fallo concurrente con consumo correcto | Solo resultado serializable, sin acceso por desafío invalidado |
| AP109 | Emisión inicial de recuperación | Exactamente 10 códigos distintos de un solo uso al completar registro seguro, sin texto plano durable (v1.51). |
| AP110 | Consumir mismo código de recuperación concurrentemente | Solo un consumo válido |
| AP111 | General y personalizado con instantes diferentes | Ambos avisos efectivos |
| AP112 | General y personalizado con mismo instante y destinatario | Un aviso lógico |
| AP113 | Mismo instante para dos destinatarios autorizados | Un aviso lógico por destinatario |
| AP114 | Propietario selecciona destinatarios vigentes | Solo selección y permisos válidos |
| AP115 | Asistente intenta cambiar directamente selección del propietario | Denegar acción directa |
| AP116 | Destinatario de otro propietario o sin acceso | Rechazar, sin fuga |
| AP117 | Revocación después de programar | No entregar al vínculo revocado |
| AP118 | Cita privatizada antes de entrega | No entregar al antiguo responsable |
| AP119 | Cambio de preferencias y revalidación ETag | No reutilizar representación obsoleta |
| AP120 | Reinicio/reintento con fuentes duplicadas | Sin duplicación de aviso lógico; no garantizar entrega única externa |

Pruebas con reloj controlado, base de datos de test, proveedor simulado y datos ficticios. Valores predeterminados de intervalos, política de recuperación y reprogramación pendientes; no inventar expectativas para ellos.
## Casos v1.9 (diseñados, no ejecutados)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP121 | Código LOGIN de 8 caracteres alfanuméricos | Aceptar formato válido según alfabeto aprobado; conservar TTL y consumo |
| AP122 | Código de 7 o 9 caracteres | Rechazar sin emitir sesión |
| AP123 | Código con caracteres no alfanuméricos | Rechazar; no inventar normalización |
| AP124 | Reenvíos separados por 119 s | Denegar segundo reenvío |
| AP125 | Reenvíos separados por exactamente 120 s con cupo | Permitir según política de frontera aprobada |
| AP126 | Cuarto reenvío dentro de 30 min | Denegar sin encolar envío |
| AP127 | Reenvío desde otro dispositivo/desafío de misma cuenta | Compartir cuota, no reiniciar espera |
| AP128 | Reenvíos simultáneos al último cupo | Como máximo una reserva admisible |
| AP129 | Reintento de envío ya reservado y reinicio del worker | Idempotencia; no perder cuota ni generar otro envío lógico |
| AP130 | Intentos de eludir cinco fallos mediante reenvío | No habilitar sesión por desafío invalidado; exigir control acumulado aprobado |
| AP131 | Cita nueva con varios responsables autorizados | Propietario y responsables seleccionados inicialmente |
| AP132 | Cita nueva sin delegación | Solo propietario seleccionado inicialmente |
| AP133 | Responsable sin acceso vigente | Excluir de selección y entrega; sin fuga |
| AP134 | Propietario deselecciona destinatario | No enviarle recordatorio efectivo tras revalidación |
| AP135 | Asistente intenta agregar destinatario ajeno | Denegar; sin ampliar permisos |
| AP136 | Intervalo personalizado válido según límites aprobados | Aceptar sin exigir pertenecer a lista predefinida |
| AP137 | Intervalo ambiguo o fuera de límites aprobados | Aclarar o rechazar; no inventar límites |
| AP138 | General y personalizado equivalentes | Deduplicar por instante y destinatario |
| AP139 | Dispositivo reporta zona válida | Detectar y ofrecer configuración manual |
| AP140 | Cambio manual de zona o zona ambigua/DST | Mantener instantes existentes; pedir aclaración según política aprobada |

Casos dependientes de decisiones abiertas quedan bloqueados hasta aprobación; usar reloj controlado, datos ficticios y proveedores simulados. No declarar PASS sin ejecución.

## Casos v1.10 (diseñados, no ejecutados)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP141 | Generación masiva de códigos LOGIN | Ocho caracteres, solo mayúsculas/números sin O, 0, I, 1 |
| AP142 | Código con O, 0, I o 1 | No autenticar; no confundir caracteres |
| AP143 | Reenvío válido tras dos errores | Código nuevo; anterior inválido; contador permanece en dos |
| AP144 | Reenvío a t0 | Nuevo vencimiento t0 + 600 s |
| AP145 | Código anterior después de rotación | No conceder sesión |
| AP146 | Quinto error tras reenvío | Invalidar desafío; siguiente código correcto no concede acceso |
| AP147 | Reenvío de desafío agotado | No reactivarlo ni reiniciar contador |
| AP148 | Verificación y rotación concurrentes | Serialización; no dos consumos ni sesión de código obsoleto |
| AP149 | Reintento de mismo envío reservado | No rotar de nuevo ni consumir cuota dos veces |
| AP150 | Reenvío desde dos dispositivos | Cuotas por cuenta y contador del desafío conservados |
| AP151 | Intervalo exactamente 1 minuto | Aceptar si demás condiciones válidas |
| AP152 | Intervalo menor a 1 minuto | Rechazar sin cambios parciales |
| AP153 | Intervalo exactamente 365 días | Aceptar si demás condiciones válidas |
| AP154 | Intervalo mayor a 365 días | Rechazar |
| AP155 | 20 avisos efectivos tras deduplicar | Aceptar por cita/destinatario |
| AP156 | 21 avisos distintos para un destinatario | Rechazar; no truncar |
| AP157 | 20 avisos para dos destinatarios | Evaluar límite independientemente por destinatario |
| AP158 | Aviso interno y push del mismo instante | Cuenta como un único aviso lógico |
| AP159 | Viaje en modo automático | Actualizar visualización; instante UTC y vencimientos intactos |
| AP160 | Viaje en modo manual | Mantener zona manual; no editar cita ni invalidar acuses |

Usar reloj controlado, proveedor simulado y transacciones concurrentes; no declarar PASS sin ejecución. Las cuestiones de UX, DST y recuperación que aún no tienen contrato se mantienen bloqueadas.

## AP161–AP184 — aceptación v1.11 (diseñados, no ejecutados)
Casos con política pendiente bloqueados hasta aprobar P23–P28.

| ID | Escenario | Resultado esperado |
|---|---|---|
| AP161 | Snapshot cifrado | Inspeccionar archivos y backups: no texto privado ni llaves planas. |
| AP162 | Integridad | Manipular ciphertext y comprobar rechazo sin lectura. |
| AP163 | Revocación offline | Al reconectar, retirar acceso antes de renderizar y bloquear cola afectada. |
| AP164 | Cuenta distinta | No reutilizar snapshot/cola/llaves de otra cuenta o propietario. |
| AP165 | Commit y caída de red | Reintentar misma clave y comprobar una sola mutación. |
| AP166 | Versión obsoleta | Detectar conflicto, no sobrescribir ni autoaprobar. |
| AP167 | Edición por asistente offline | Tras sincronización válida, crear solicitud; cita original intacta. |
| AP168 | Modo no verificado | Mostrar desconexión y no afirmar persistencia/entrega. |
| AP169 | Fecha sin hora | Conservar fecha civil sin introducir medianoche. |
| AP170 | Día completo | Distinguir de fecha sin hora y validar rango según contrato. |
| AP171 | Viaje | No desplazar fecha civil ni instante de cita temporizada. |
| AP172 | Aviso sin hora | Sin hora individual explícita, pedirla y no encolar. |
| AP173 | Frecuencias | Probar diarias/semanales/mensuales/anuales/personalizadas conforme a contrato. |
| AP174 | Fecha inexistente | Aplicar último día del mes y preservar día nominal (v1.15); casos personalizados pendientes. |
| AP175 | DST | Solicitar elección explícita válida si hora ambigua o inexistente, sin ajuste automático (v1.50). |
| AP176 | Expansión acotada | Rechazar consulta/serie que excede límites aprobados. |
| AP177 | Edición de serie | Solicitar aprobación de propietario para asistente y exigir alcance. |
| AP178 | Acuses de serie | No copiar acuse automáticamente a otra ocurrencia. |
| AP179 | Privacidad de serie | No revelar ocurrencia privada en listados, caché o NLU. |
| AP180 | Tema automático | Seguir cambios del sistema en modo automático. |
| AP181 | Tema manual | Prevalecer sobre sistema; probar contraste y navegación. |
| AP182 | Micrófono | Denegación no impide agenda manual; iniciar solo por acción explícita. |
| AP183 | Texto y voz | Respuesta hablada coincide con estado confirmado; detener audio. |
| AP184 | Voz sensible | No leer secretos ni detalles revocados; no afirmar guardado de borrador. |

## Aplicación v1.12
Casos AP185–AP200 (diseñados, no ejecutados; cuando dependan de P23/P24/P27, esperar aprobación).

| ID | Caso | Resultado esperado |
|---|---|---|
| AP185 | Android/iOS | Solo apps móviles habilitan almacén privado cifrado y cola, tras política aprobada. |
| AP186 | Web desconectada | Sin persistencia privada offline ni cola; no presentar agenda anterior como vigente. |
| AP187 | Vigencia antes del límite | Con alcance vigente, integridad y desbloqueo correcto, permitir solo operaciones habilitadas. |
| AP188 | Exactamente 168 horas desde última validación | Bloquear y purgar snapshot y cola vencidos antes de lectura/sync; validar online para datos nuevos. |
| AP189 | Desbloqueo o sync fallido | No renovar plazo de validación. |
| AP190 | Reloj atrasado o reinicio | No extender plazo; si no es comprobable, denegar. |
| AP191 | Biometría o credencial de sistema | Desbloqueo permitido con mecanismo compatible y verificación exitosa. |
| AP192 | Cancelación/fallo/desprotección del sistema | No desbloquear ni permitir bypass. |
| AP193 | Reconexión normal | Iniciar sync automáticamente tras revalidar identidad, alcance y versiones. |
| AP194 | Reconexión sin sesión válida | No enviar cola hasta autenticar según política. |
| AP195 | Conflicto de versión | Mostrar diferencias autorizadas y esperar decisión manual; no sobrescribir. |
| AP196 | Otro cambio durante resolución | Revalidar y volver a conflicto, sin aplicar versión obsoleta. |
| AP197 | Revocación mientras offline | Reconexión bloquea acceso antes de mostrar/enviar; otras relaciones no se ven afectadas. |
| AP198 | Edición por asistente resuelta manualmente | Generar solicitud autorizada; no aplicar cambio directo. |
| AP199 | Entrada de texto | Respuesta escrita, sin TTS automático. |
| AP200 | Entrada de voz | Respuesta escrita y hablada automáticamente cuando permitido; fallo TTS no elimina texto; no leer secretos. |

## AP201–AP218 — aceptación v1.13 (diseñados, no ejecutados)
Las pruebas que dependen de semánticas pendientes quedan bloqueadas por P23–P26 hasta aprobar contrato.

| ID | Escenario | Resultado esperado |
|---|---|---|
| AP201 | Snapshot autorizado | Incluye citas privadas propias y compartidas autorizadas dentro de rango; excluye privadas ajenas. |
| AP202 | Ventana de descarga | Solo citas autorizadas solapadas con últimos 30/próximos 90 días según zona efectiva, inicio inclusivo/fin exclusivo cuando exista intervalo; no descarga general (v1.50). |
| AP203 | Crear offline | Pendiente local; una sola creación central tras sincronizar y validar. |
| AP204 | Modificar offline por asistente | Crear solicitud pendiente tras sync, no cambiar cita directamente. |
| AP205 | Cancelar/eliminar offline | Aplicar autorización normal y eliminación lógica; no mutación antes de sync. |
| AP206 | Comentario propio | Agregar/editar autorizado; no cambios de cita ni edición ajena. |
| AP207 | Acuse y realizado | Independientes, revisión vigente, no cuentan antes de persistir. |
| AP208 | Delegación preparada | Validar relación, privacidad, versión y aprobación aplicable. |
| AP209 | Aprobación preparada | Solo propietario original; no aceptar aprobación local como efectiva. |
| AP210 | Aprobación obsoleta | Conflicto si cambia versión/solicitud o permiso; no autoaplicar. |
| AP211 | Operación fuera de matriz | No habilitar restauración/eliminación de comentarios offline por inferencia. |
| AP212 | Vencimiento 168h | Bloquear/purgar snapshot y cola incluso cambios sin sincronizar; no renovar por desbloqueo. |
| AP213 | App suspendida al vencer | Antes de cualquier acceso/sync al volver, purgar; no afirmar ejecución mientras suspendida. |
| AP214 | Backup local | No recuperar cola vencida; servidor e historial permanecen intactos. |
| AP215 | Editar ocurrencia | Ámbito explícito una; no cambiar otras por defecto. |
| AP216 | Editar futuras | Ámbito desde ocurrencia elegida; no ampliar silenciosamente. |
| AP217 | Editar serie | Ámbito toda serie explícito y aprobación según rol; conserva ocurrencias pasadas y realizadas; otros casos terminales pendientes. |
| AP218 | Recordatorio sin hora | Solicitar hora individual explícita; sin hora no encolar ni inventar medianoche. |


## AP219–AP242 — aceptación v1.14 (diseñados, no ejecutados)
Los casos con detalles pendientes de P23–P26 se completarán después de aprobación; no se declaran PASS.

| ID | Escenario | Resultado esperado |
|---|---|---|
| AP219 | Aviso 48 h | Aviso programado en relación con el vencimiento del alcance, no con último desbloqueo. |
| AP220 | Aviso 24 h | Aviso programado 24 h antes, sin renovar plazo. |
| AP221 | Aviso 1 h | Aviso programado 1 h antes, con advertencia de pérdida de cola. |
| AP222 | SO suspendido o avisos denegados | No garantizar entrega; purgar antes de lectura/sync al vencer aunque avisos no se entreguen. |
| AP223 | Revalidación exitosa | Recalcular avisos del alcance con nueva vigencia; no conservar una programación obsoleta. |
| AP224 | Conflicto conservar servidor | Solo tras revalidación, conservar estado autorizado del servidor sin aplicar cambio local. |
| AP225 | Conflicto proponer local | Revalidar versión y permisos; para asistente, nueva solicitud de aprobación, no escritura directa. |
| AP226 | Conflicto combinar campos | Usuario selecciona campos explícitamente; validar conjunto y permisos, sin mezcla silenciosa. |
| AP227 | Conflicto y nueva revisión | Rechazar resolución obsoleta y volver a presentar diferencias autorizadas. |
| AP228 | Conflicto tras revocación o expiración | No revelar valores ni enviar cambios no autorizados; aplicar reglas de bloqueo/purga vigentes. |
| AP229 | Serie indefinida | Aceptar opción explícita sin fin, expansión acotada según contrato pendiente. |
| AP230 | Serie hasta fecha | Aceptar fecha explícita válida; extremos según contrato pendiente. |
| AP231 | Serie por cantidad | Aceptar cantidad explícita positiva según límites y conteo pendientes. |
| AP232 | Finalización contradictoria | No aplicar sin aclarar modos incompatibles. |
| AP233 | Editar toda la serie con ocurrencias pasadas | No alterar datos, acuses ni historial de las pasadas. |
| AP234 | Editar serie con realizada futura | Preservar ocurrencia realizada aunque su fecha sea futura. |
| AP235 | Editar futuras desde ocurrencia elegida | Preservar históricas/realizadas y no ampliar alcance; validar caso límite pendiente. |
| AP236 | Asistente solicita cambio de serie | No aplicar sin aprobación del propietario; preservar ocurrencias protegidas incluso al aprobar. |
| AP237 | Día completo ocupado | Bloquea disponibilidad en su rango según contrato, sin exponer detalles privados. |
| AP238 | Día completo disponible | No bloquea disponibilidad por ese evento. |
| AP239 | Evento con horario de varios días | Aceptar rango temporal válido, conservar instante y zona. |
| AP240 | Evento sin horario de varios días | Aceptar rango civil válido, no inventar medianoche u horas. |
| AP241 | Evento día completo de varios días | Respetar rango civil y estado ocupado/disponible; semántica de extremos pendiente. |
| AP242 | NLU datos ambiguos de serie o duración | Solicitar datos faltantes; no asumir finalización ni disponibilidad. |

## v1.15 — AP243–AP266 (diseñadas, no ejecutadas)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP243 | Cruce de horarios detectado | Advertir; no guardar hasta confirmación explícita. |
| AP244 | Cruce confirmado | Permitir continuar si sesión, versiones y permisos vigentes. |
| AP245 | Cruce cambia tras confirmación | Revalidar y pedir confirmación nueva; no aplicar automáticamente. |
| AP246 | Cruce de asistente | Confirmar cruce no reemplaza aprobación del propietario. |
| AP247 | Cruce con evento privado | Mostrar únicamente horario ocupado sin detalles; no revelar título, motivo, lugar, identificador ni responsable de la cita privada. |
| AP248 | TIMED sin fin | Aceptar inicio válido sin duración inventada. |
| AP249 | TIMED sin inicio | Rechazar y solicitar inicio. |
| AP250 | TIMED fin anterior o igual | Rechazar fin inválido. |
| AP251 | Cruce sin fin | Advertir coincidencia de inicio o inicio dentro de intervalo conocido; no inventar duración. Extremos y alcance pendientes P29. |
| AP252 | Serie día 31 febrero común | Ajustar a 28 manteniendo día nominal 31. |
| AP253 | Serie día 31 febrero bisiesto | Ajustar a 29 manteniendo día nominal 31. |
| AP254 | Marzo posterior a febrero ajustado | Volver al día 31. |
| AP255 | Serie día 30 febrero | Ajustar al último día y preservar nominal 30. |
| AP256 | Edición de serie con ajuste | Conservar ocurrencias pasadas y realizadas; respetar autorización. |
| AP257 | Categoría de propietario activo | Mostrar únicamente catálogo autorizado y color textual accesible. |
| AP258 | Categoría ajena | Rechazar referencia de otro propietario. |
| AP259 | Asistente edita categoría de cita | Crear solicitud, no aplicar directamente. |
| AP260 | Búsqueda con error de escritura | Recuperar coincidencias según contrato P31 y benchmark; no inventar umbral. |
| AP261 | Búsqueda con filtros | Resultado respeta intersección de filtros y permisos. |
| AP262 | Búsqueda privada ajena | No aparece en resultados, conteos ni sugerencias. |
| AP263 | Búsqueda tras revocación | Excluir alcance revocado antes de responder o 304. |
| AP264 | Búsqueda tras cambio de categoría | Invalidar resultados pertinentes y revalidar. |
| AP265 | Adjuntos solicitados | No existe funcionalidad de carga MVP; informar aplazamiento. |
| AP266 | Sincronización con cruce nuevo | Revalidar antes de aplicar; pedir confirmación y aprobación cuando corresponda. |

## v1.16 — AP267–AP290 (diseñadas, no ejecutadas)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP267 | Cita sin categorías | Aceptar lista vacía o ausencia según contrato; no asignar categoría por inferencia. |
| AP268 | Cita con varias categorías propias | Aceptar referencias autorizadas; mostrar todas con etiqueta textual. |
| AP269 | Categorías de otro propietario | Rechazar referencias cruzadas; no revelar catálogo ajeno. |
| AP270 | Propietario administra catálogo | Aplicar acción autorizada y auditar; validar versión y reglas de ciclo de vida. |
| AP271 | Asistente crea categoría | Registrar solicitud; no crear antes de aprobación. |
| AP272 | Asistente modifica categoría | Registrar solicitud; preservar catálogo vigente hasta aprobación. |
| AP273 | Asistente retira categoría | Registrar solicitud; no mutar catálogo ni citas; revalidar asociaciones al aprobar; bloquear eliminación si existen citas asociadas (v1.17); detalles históricos P30. |
| AP274 | Aprobación de catálogo por tercero | Rechazar; solo propietario del catálogo puede aprobar. |
| AP275 | Solicitud de catálogo tras revocación | No ejecutar; revalidar vínculo, preservar historial según política. |
| AP276 | Asistente cambia categorías de cita existente | Requiere autorización de cita; no basta permiso de catálogo. |
| AP277 | Dos citas sin fin con inicio igual | Advertir y requerir confirmación, sin duración ficticia. |
| AP278 | Dos citas sin fin con inicios distintos | No detectar cruce por duración inventada. |
| AP279 | Inicio sin fin dentro de intervalo conocido | Advertir, independientemente del orden de comparación. |
| AP280 | Inicio sin fin fuera del intervalo conocido | No advertir por ese criterio; extremos pendientes. |
| AP281 | Cruce privado | Mostrar solo horario ocupado; no revelar datos del evento. |
| AP282 | Agenda privada por identificador | Denegar detalle aunque se muestre ocupado. |
| AP283 | Disponibilidad de otro propietario sin vínculo | No mostrar bloque ni detalles. |
| AP284 | Búsqueda online por campos aprobados | Validar título, motivo, lugar, persona, expediente, categoría, responsable, fecha con datos sintéticos. |
| AP285 | Búsqueda por texto exclusivo de comentario | No recuperar cita por comentario como campo indexado. |
| AP286 | Búsqueda tolerante | Medir coincidencia de errores sin inventar umbral; autorización antes del resultado. |
| AP287 | Búsqueda offline móvil | Básica sobre datos cifrados autorizados, sin solicitar servicio remoto. |
| AP288 | Búsqueda offline con plazo vencido | Bloquear y purgar; no recuperar resultados incluso por índice local. |
| AP289 | Cambio de propietario y búsqueda cacheada | Invalidar representación y filtros; no mostrar resultados anteriores. |
| AP290 | Cambio de visibilidad o catálogo con caché | Revalidar permisos y revisiones antes de 304; no filtrar datos privados. |

## Actualización v1.17
AP291–AP314 (diseñadas, no ejecutadas).

| ID | Caso | Resultado esperado |
|---|---|---|
| AP291 | Creación TIMED completa | Aceptar con título, fecha, motivo, lugar e inicio; fin opcional. |
| AP292 | Sin título | No crear; pedir título. |
| AP293 | Sin fecha | No crear; pedir fecha. |
| AP294 | Sin motivo | No crear; pedir motivo. |
| AP295 | Sin lugar | No crear; pedir lugar. |
| AP296 | TIMED sin inicio | No crear; pedir inicio. |
| AP297 | DATE_ONLY sin hora | Aceptar si demás campos obligatorios están presentes. |
| AP298 | ALL_DAY sin hora | Aceptar si demás campos obligatorios están presentes. |
| AP299 | Campos obligatorios solo espacios | Rechazar; no generar sustitutos. |
| AP300 | Prioridad baja/normal/alta/urgente | Aceptar valores aprobados; comprobar cada opción. |
| AP301 | Prioridad desconocida | Rechazar; no mapear arbitrariamente. |
| AP302 | Urgente por asistente | No eludir aprobación ni permisos. |
| AP303 | Cero categorías | Aceptar sin asignación automática. |
| AP304 | Exactamente 10 categorías propias distintas | Aceptar si todas autorizadas. |
| AP305 | 11 categorías distintas | Rechazar sin truncar ni mutar. |
| AP306 | Dos altas concurrentes desde 9 categorías | Nunca dejar más de 10 asociaciones distintas. |
| AP307 | Eliminar categoría con cita activa asociada | Bloquear sin eliminar ni desvincular (alcance actualizado v1.18). |
| AP308 | Asistente solicita eliminación con asociación activa | No aplicar incluso si se intenta aprobar; conservar auditoría sin revelar citas privadas. |
| AP309 | Carrera asociar cita activa y eliminar | No crear referencias inválidas ni retirar categoría con asociación activa; preservar históricas. |
| AP310 | Vistas diaria/semanal/mensual | Verificar rangos, permisos y cambio de vista sin fuga de otro propietario; inicio mensual y semana lunes. |
| AP311 | Ubicación de texto y dirección | Conservar valores provistos; dirección obligatoria para presencial; no inventar dirección o geocodificación. |
| AP312 | Sin enlace de mapas | Aceptar ausencia; no generar enlace por inferencia. |
| AP313 | Enlace de mapas malicioso | No ejecutar contenido activo ni recuperar URL arbitraria; contrato final según P36. |
| AP314 | NLU/offline con motivo ausente o 11 categorías | Pedir aclaración/corrección; servidor rechaza aplicación inválida. |

## Actualización v1.18 — decisiones vigentes
AP315–AP338 (diseñadas, no ejecutadas; los escenarios que dependen de definición exacta de actividad/modalidad requieren cierre P35/P38).

| ID | Caso | Resultado esperado |
|---|---|---|
| AP315 | Creación sin prioridad | Normal aplicada por backend y visible en clientes. |
| AP316 | Crear con prioridad baja | Conservar baja; permitir cambiar según permisos. |
| AP317 | Crear con prioridad alta | Conservar alta; no reemplazar por normal. |
| AP318 | Crear con prioridad urgente | Conservar urgente; diferencia visual y filtro. |
| AP319 | Urgente frente a normal con iguales datos | Mismos avisos y recordatorios ordinarios; ningún aviso adicional por prioridad. |
| AP320 | Editar sin enviar prioridad | Conservar prioridad previa. |
| AP321 | Asistente intenta cambiar prioridad | Crear solicitud; no aplicar sin propietario. |
| AP322 | Presencial sin dirección | No finalizar creación; requerir dirección. |
| AP323 | Presencial con dirección en blanco | Rechazar como ausente. |
| AP324 | Presencial con dirección válida | Aceptar si cumple demás campos y permisos. |
| AP325 | Compromiso no presencial sin dirección | No exigir dirección; lugar sigue obligatorio. |
| AP326 | Compromiso con lugar ausente | Rechazar aunque tenga dirección. |
| AP327 | NLU presencial sin dirección | Preguntar; no inventar dirección. |
| AP328 | NLU sin prioridad | No fabricar etiqueta BIO; regla determinista normal al crear. |
| AP329 | Vista inicial web | Mensual; semana comienza lunes. |
| AP330 | Vista inicial móvil | Mensual; semana comienza lunes. |
| AP331 | Cambiar diaria/semanal/mensual | Rangos y permisos correctos; lunes en encabezados aplicables. |
| AP332 | Categoría con una asociación activa | Bloquear retirada, sin alteraciones colaterales. |
| AP333 | Categoría solo con referencias históricas | Permitir retirada; conservar referencias e historial. |
| AP334 | Categoría sin asociaciones | Permitir retirada autorizada. |
| AP335 | Asistente solicita retiro permitido | No ejecutar sin aprobación del propietario; revalidar actividad. |
| AP336 | Asociación activa creada mientras solicitud pendiente | Bloquear al aprobar si asociación activa existe. |
| AP337 | Retirada y búsqueda/caché | Invalidar catálogo y filtros; historial intacto; no exponer datos privados. |
| AP338 | Offline con categoría retirada o dirección presencial ausente | Revalidar al sincronizar; conflicto/rechazo sin reasignar, mutar historial ni saltar aprobación. |

## Actualización v1.19
AP339–AP362 (diseñadas, no ejecutadas). Casos de frontera temporal y unicidad de retiradas requieren cerrar P30/P38.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP339 | Modalidades admitidas | Aceptar las cuatro opciones según contrato; no aceptar una quinta inventada. |
| AP340 | Presencial sin dirección | Rechazar o aclarar antes de persistir. |
| AP341 | Virtual sin dirección | No exigir dirección; lugar obligatorio. |
| AP342 | Telefónica sin dirección | No exigir dirección; lugar obligatorio. |
| AP343 | Otra personalizada sin dirección | No exigir dirección por defecto; lugar obligatorio; resolver catálogo autorizado, representación técnica pendiente. |
| AP344 | Asistente cambia modalidad | Solicitud al propietario; revalidar dirección y nuevo acuse tras cambio efectivo. |
| AP345 | Hora medianoche | Mostrar 12:00 AM sin cambiar instante. |
| AP346 | Hora mediodía | Mostrar 12:00 PM sin cambiar instante. |
| AP347 | Entrada voz a las doce ambigua | Solicitar aclaración, no inventar AM/PM. |
| AP348 | Zona visual manual y AM/PM | Respetar zona manual y conservar instante. |
| AP349 | Dos categorías mismo nombre con mayúsculas distintas en un propietario | Rechazar duplicado. |
| AP350 | Mismo nombre en propietarios distintos | Permitir independientemente, sin fuga. |
| AP351 | Creación concurrente de nombres equivalentes por mayúsculas | Como máximo una categoría válida en catálogo bajo alcance de unicidad. |
| AP352 | Asistente solicita cambio de nombre duplicado | No aplicar al aprobar; revalidar unicidad. |
| AP353 | Categoría asociada a cita pendiente futura | Bloquear retirada. |
| AP354 | Categoría asociada a cita en proceso actual | Bloquear retirada. |
| AP355 | Categoría solo asociada a cita pendiente pasada | No bloquear por esa asociación; conservar historial. |
| AP356 | Categoría solo asociada a cita realizada futura | No bloquear por esa asociación; conservar historial. |
| AP357 | Propietario restaura cita con categoría retirada | Conservar referencia histórica, no reactivar ni ofrecer para nuevas selecciones. |
| AP358 | Asistente intenta restaurar cita histórica | Denegar sin cambios. |
| AP359 | Agregar categoría retirada por API o snapshot antiguo | Rechazar nueva asociación, preservar las existentes. |
| AP360 | Retirada/restauración con caché anterior | Revalidar permisos y versión; catálogo seleccionable separado de histórico. |
| AP361 | Cuenta en dos dispositivos con temas distintos | Cambiar tema en uno no modifica el otro. |
| AP362 | Tema visual y almacenamiento | Respetar sistema/manual local; no utilizar LocalStorage ni guardar secretos; mecanismo pendiente. |

## Actualización v1.20 — decisiones vigentes
Casos diseñados, no ejecutados.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP363 | Crear sin modalidad | Aplicar presencial modificable; exigir dirección. |
| AP364 | Crear con modalidad virtual explícita | Respetar modalidad; dirección no obligatoria. |
| AP365 | Editar sin campo modalidad | Conservar modalidad existente. |
| AP366 | Modalidad personalizada reutilizada | Resolver entrada del catálogo autorizado del propietario. |
| AP367 | Modalidad personalizada de otro propietario | Rechazar sin exponer datos. |
| AP368 | Modalidad personalizada inexistente | No inventar catálogo; solicitar corrección. |
| AP369 | Virtual sin enlace de reunión | Válido si demás campos completos. |
| AP370 | Telefónica sin número | Válido si demás campos completos. |
| AP371 | Presencial sin dirección por NLU | Pedir dirección antes de confirmar y ejecutar. |
| AP372 | Asistente cambia modalidad de cita | Confirmación NLU si aplica, solicitud y aprobación de propietario. |
| AP373 | Crear categoría con nombre retirado | Nuevo ID, referencia histórica anterior intacta. |
| AP374 | Nombre activo equivalente por mayúsculas | Rechazar duplicado dentro del propietario. |
| AP375 | Dos altas concurrentes con nombre histórico | Como máximo una nueva categoría activa equivalente. |
| AP376 | Cita restaurada con categoría histórica homónima | Mantener ID histórico no seleccionable, sin sustituir. |
| AP377 | Búsqueda/caché con nombre reutilizado | Distinguir identidades y respetar acceso. |
| AP378 | NLU texto sin conexión móvil | Informar indisponibilidad; agenda manual sigue. |
| AP379 | NLU voz sin conexión | No interpretar comando ni afirmar ejecución. |
| AP380 | Cliente solicita modelo NLU para offline | No distribuir pesos para inferencia cliente. |
| AP381 | NLU creación sin confirmación | No persistir ni crear solicitud. |
| AP382 | NLU acuse/comentario/realización sin confirmación | No mutar datos. |
| AP383 | NLU consulta autorizada | Responder sin confirmación de mutación; proteger datos. |
| AP384 | Asistente confirma modificación NLU | Solo solicitud; cita intacta sin aprobación. |
| AP385 | Permiso revocado después de propuesta | Denegar confirmación sin mutación. |
| AP386 | Propuesta cancelada o versión obsoleta | No ejecutar; revalidar o pedir nueva propuesta según caso. |

## Actualización v1.21 — decisiones vigentes
Casos diseñados, no ejecutados.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP387 | Propietario crea modalidad personalizada | Alta directa dentro de su catálogo. |
| AP388 | Asistente con vínculo vigente crea modalidad | Alta directa sin solicitud de catálogo. |
| AP389 | Asistente edita modalidad de otro propietario sin vínculo | Denegar sin revelar datos. |
| AP390 | Asistente revocado intenta administrar modalidad | Denegar incluso con sesión de otro vínculo válida. |
| AP391 | Asistente modifica modalidad de cita existente | Crear solicitud de autorización, no modificar cita. |
| AP392 | Asistente administra categorías | Mantener aprobación requerida para categorías. |
| AP393 | Nombre Modalidad vs MODALIDAD mismo propietario | Rechazar duplicado activo. |
| AP394 | Nombre igual entre propietarios independientes | Permitir sin compartir IDs. |
| AP395 | Dos altas concurrentes con nombre equivalente | Como máximo una válida; preservar unicidad. |
| AP396 | Retirar modalidad asociada a cita futura pendiente | Bloquear retirada. |
| AP397 | Retirar modalidad asociada a cita actual en proceso | Bloquear retirada. |
| AP398 | Modalidad asociada solo a citas históricas | Permitir retirada conservando referencias históricas. |
| AP399 | Bloqueo debido a cita privada no visible | Error sin datos de la cita. |
| AP400 | Restaurar cita con modalidad histórica | Conservar referencia no seleccionable sin reactivar catálogo. |
| AP401 | Confirmar propuesta válida por botón | Ejecutar solo una vez si autorizada y vigente. |
| AP402 | Confirmar propuesta válida por comando explícito de voz | Revalidar y ejecutar solo una vez. |
| AP403 | Voz ambiental, silencio o confirmación ambigua | No ejecutar; pedir aclaración. |
| AP404 | Confirmación escrita por chat sin botón | No ejecutar mediante canal no aprobado. |
| AP405 | Confirmación al cumplir 5 minutos | Rechazar propuesta expirada. |
| AP406 | Cambiar payload después de emitir propuesta | Invalidar y emitir propuesta nueva para nueva confirmación. |
| AP407 | Repetir confirmación por botón y voz simultáneos | Consumir una sola vez, sin mutación duplicada. |
| AP408 | Asistente confirma propuesta de cambio de cita | Solo solicitud; aprobación de propietario independiente. |
| AP409 | STT móvil sin Internet | No ofrecer transcripción ni NLU; agenda manual disponible. |
| AP410 | STT EC2 indisponible o saturado | Informar error; no inventar resultado, mantener entrada de texto si NLU disponible y agenda manual. |

## Actualización v1.22 — decisiones vigentes
Casos diseñados, NO EJECUTADOS.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP411 | Audio de exactamente 60 s | Aceptar si formato, permisos y controles válidos. |
| AP412 | Audio superior a 60 s o duración declarada falsa | Rechazar sin transcribir parcialmente ni ejecutar. |
| AP413 | Transcripción exitosa | Eliminar audio y temporales inmediatamente; conservar texto solo según política. |
| AP414 | Fallo/cancelación/timeout STT | Limpiar temporales y no ejecutar acción. |
| AP415 | Caída del proceso durante streaming de audio | No persistir grabaciones; impedir acceso/reuso, descartar solicitud interrumpida y asegurar limpieza de buffers al morir proceso (v1.39/v1.41). |
| AP416 | Inspección logs/cache/backups | No contienen audio ni secretos; no exponer contenido privado. |
| AP417 | Historial dentro de 30 días | Solo actor y contexto autorizados pueden acceder. |
| AP418 | Historial vencido | No servir y purgar cada mensaje a 30 días desde su creación, sin extender plazo por conversación (v1.51). |
| AP419 | Actor diferente incluso mismo propietario | Denegar consulta de historial privado ajeno. |
| AP420 | Revocación de acceso a cita referenciada | No mostrar detalles revocados en historial. |
| AP421 | Propuesta antigua visible en historial | No ejecutar al confirmar después de 5 minutos. |
| AP422 | Historial y auditoría | Retención de historial no elimina auditoría por inferencia ni habilita entrenamiento. |
| AP423 | Benchmark TTS local | Comparar mismas frases, calidad, latencia, CPU/RAM, privacidad y licencias; no elegir sin evidencia. |
| AP424 | Motor TTS envía texto a tercero | No aprobar como motor local privado. |
| AP425 | Fallo TTS | Conservar texto y estado real; no activar micrófono. |
| AP426 | Dos mutaciones en una orden | Separar propuestas y confirmar cada una, sin confirmación global. |
| AP427 | Consulta y mutación combinadas | Consulta autorizada directa; confirmar mutación individual. |
| AP428 | Separación ambigua o negación | Pedir aclaración; ninguna mutación automática. |
| AP429 | Confirmar solo primera propuesta | No ejecutar propuestas restantes. |
| AP430 | Propietario original aprueba vía NLU | Mostrar solicitud única/diferencia, confirmar, exigir código de correo válido del propietario (v1.23) y aplicar transacción autorizada una sola vez. |
| AP431 | Asistente intenta aprobar vía NLU | Denegar sin cambiar cita ni solicitud. |
| AP432 | Propietario distinto intenta aprobar | Denegar sin revelar solicitud ajena. |
| AP433 | Solicitud cambia o vínculo se revoca antes de confirmar | Revalidar y rechazar propuesta obsoleta/revocada. |
| AP434 | Confirmación duplicada botón/voz de aprobación | Una sola aplicación con auditoría y notificación. |


## Actualización v1.23 — decisiones vigentes
Casos diseñados, NO EJECUTADOS.

| ID | Caso | Resultado esperado |
|---|---|---|
| AP435 | Eliminar conversación propia antes de 30 días | No servirla; invalidar lectura/caché sin afectar citas y auditoría. |
| AP436 | Eliminar todo historial propio | Eliminar acceso a todo el historial autorizado del usuario sin afectar a otros actores. |
| AP437 | Eliminar conversación ajena o de ámbito no autorizado | Denegar sin revelar contenido ni existencia. |
| AP438 | Restaurar respaldo anterior a borrado | No resucitar conversaciones borradas; protocolo físico pendiente. |
| AP439 | Historial eliminado y propuesta previa | No recuperar una propuesta desde historial; política de propuestas activas pendiente; nunca omitir autorización. |
| AP440 | Cinco instrucciones claras | Aceptar para interpretación, confirmar cada mutación individualmente. |
| AP441 | Seis instrucciones incluidas consultas | No ejecutar subconjunto; pedir separación. |
| AP442 | Cinco instrucciones con negación/ambigüedad | Clarificar, sin mutación automática. |
| AP443 | Aprobación UI sin reautenticación | No aplicar cambio aunque sesión esté activa. |
| AP444 | Aprobación NLU confirmada por voz sin código | No aplicar; pedir código por canal seguro. |
| AP445 | Aprobación con desafío correcto ligado al acto | Aplicar una vez tras revalidar permisos, versiones y confirmación. |
| AP446 | Código LOGIN usado para aprobar | Rechazar por propósito distinto. |
| AP447 | Código de otra solicitud, sesión o propietario | Rechazar sin efectos. |
| AP448 | Propuesta vence mientras se verifica código | No aplicar ni extender automáticamente. |
| AP449 | Aprobación offline preparada | No aplicar al reconectar sin código válido y confirmación vigente. |
| AP450 | Confirmaciones/consumo concurrentes | Una sola aplicación, auditoría y notificación. |
| AP451 | Código escrito o dictado al chat | No usarlo como prueba de identidad ni persistirlo/reproducirlo. |
| AP452 | Privacidad vocal restringida elegida por usuario | TTS no recibe campos restringidos; texto sujeto a permisos. |
| AP453 | Preferencias vocales no disponibles | No habilitar voz antes de configurar privacidad; ofrecer texto. |
| AP454 | Cinco sesiones activas | Mantener cupo máximo por cuenta, independiente de los propietarios. |
| AP455 | Altas concurrentes para sexta sesión | Nunca alcanzar seis activas; exigir selección de una sesión anterior propia y sustitución atómica. |
| AP456 | Listar sesiones y actividad | Solo propias; sin credenciales ni datos ajenos. |
| AP457 | Cierre remoto con refresh/push/sync/304/propuesta anterior | Denegar acceso y renovación de sesión revocada; no afectar otras sesiones. |
| AP458 | Sesión revocada en dispositivo desconectado | No prometer revocación instantánea; bloquear al revalidar y respetar purga de siete días. |

## AP459–AP482 — v1.24 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP459 | APPROVAL formato válido | 8 caracteres mayúsculas/números y sin O0I1; acepta solo código vigente vinculado. |
| AP460 | APPROVAL formato inválido | Rechazar sin aceptar código ambiguo ni propósito incorrecto. |
| AP461 | APPROVAL a 179 s | Puede validar si todo lo demás permanece vigente. |
| AP462 | APPROVAL a 180 s | Rechazar por expiración desde emisión. |
| AP463 | Cinco errores APPROVAL | Invalida desafío, no aprobar después. |
| AP464 | Código LOGIN en APPROVAL | Denegar aunque el código esté vigente. |
| AP465 | Código APPROVAL para otra solicitud | Denegar por vinculación incorrecta. |
| AP466 | Propuesta NLU expira antes de código | No aprobar aunque código siga vigente. |
| AP467 | Aprobación offline preparada | No ejecutar sin reautenticación online validada. |
| AP468 | Quinta sesión completa | Permitir si hay cupo y autenticación completa. |
| AP469 | Sexta sesión autenticada | Mostrar selector de sesiones propias sin conceder acceso a agenda. |
| AP470 | Sexta sesión sin selección | No emitir nueva sesión ni cerrar anteriores. |
| AP471 | Selección de sesión ajena | Denegar sin cambiar sesiones. |
| AP472 | Selección propia válida | Revocar familia elegida y crear nueva sesión atómicamente. |
| AP473 | Sustituciones concurrentes | Nunca más de cinco sesiones activas; sin revocaciones accidentales. |
| AP474 | Fallo de transacción de reemplazo | Conservar estado previo sin sesión adicional. |
| AP475 | Access Token a 15 min | Denegar token vencido; renovar solo si refresh/sesión vigentes. |
| AP476 | Refresh Token al día 30 | Denegar aunque haya rotado previamente. |
| AP477 | Rotación en día 29 | No extender vencimiento absoluto de familia. |
| AP478 | Reutilización de refresh rotado | Aplicar control de reutilización y revocación vigente. |
| AP479 | Primer uso de voz sin preferencia | Tipos de datos inicialmente deshabilitados; exigir configuración explícita, ofrecer texto sin flujo vocal hasta configurar (v1.51). |
| AP480 | Preferencia vocal excluye expediente | No enviar expediente a TTS; mantener solo información autorizada. |
| AP481 | Intento de exportar historial PDF/JSON | No ofrecer función ni devolver exportación por API. |
| AP482 | Consulta y borrado de historial propio | Mantener lectura autorizada y borrado individual/total sin borrar auditoría. |

## AP483–AP506 — v1.25 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP483 | Contraseña 11 caracteres | Rechazar en servidor. |
| AP484 | Contraseña 12 caracteres no comprometida | Aceptar si cumple controles restantes, sin omitir segundo paso. |
| AP485 | Frase con espacios | Aceptar si longitud y controles válidos; sin truncamiento silencioso. |
| AP486 | Contraseña conocida comprometida | Rechazar registro, cambio y recuperación sin registrar secreto. |
| AP487 | Detector comprometidas | No enviar contraseña en claro a terceros; fallo no equivale a verificación exitosa. |
| AP488 | Cambio voluntario con 5 sesiones | Revocar las cinco y sus familias; exigir LOGIN completo. |
| AP489 | Recuperación de contraseña | Revocar todas las sesiones y familias incluida actual; exigir LOGIN completo. |
| AP490 | Cambio falla antes de commit | No dejar credencial y revocación en estado parcial. |
| AP491 | Access previo a cambio | Denegar endpoints, 304 y confirmaciones tras revocación. |
| AP492 | Refresh previo a cambio | No renovar; sesiones de otras cuentas intactas. |
| AP493 | Móvil offline durante cambio | No prometer borrado instantáneo; revalidar al reconectar y purgar al vencer permiso. |
| AP494 | Sesión sin actividad por horas | No cerrar por inactividad; validar expiración/revocación. |
| AP495 | Inactividad hasta día 30 | No extender refresh absoluto por actividad ni rotación. |
| AP496 | APPROVAL reenvío a 59 s | Rechazar sin enviar código. |
| AP497 | APPROVAL reenvío a 60 s | Permitir si cuota y desafío vigentes. |
| AP498 | Tercer reenvío en 15 min | Rechazar por cuenta aunque cambie sesión o solicitud. |
| AP499 | Reenvíos concurrentes | No superar dos por ventana móvil ni duplicar emisión. |
| AP500 | Reenvío tras errores | Invalidar anterior, conservar errores; nuevo TTL 3 min sin extender propuesta. |
| AP501 | LOGIN tras cambio de política APPROVAL | Mantener 120 s, 3/30 min y 10 min propios. |
| AP502 | Control nombres desactivado | Excluir nombres antes del TTS; no ampliar permisos. |
| AP503 | Controles mixtos de expediente, dirección, horario, motivo | Aplicar cada elección independientemente y filtrar información no autorizada. |
| AP504 | Preferencias vocales ausentes | Exigir configuración previa; ofrecer texto sin reproducir contenido confidencial. |
| AP505 | Estimación AWS superior a 18 USD/mes | Bloquear contratación/despliegue; presentar alternativas para aprobación. |
| AP506 | Estimación AWS inferior a 18 pero sin pruebas de capacidad | No aprovisionar; exigir evidencia, riesgo y aprobación; costos externos separados. |

## AP507–AP530 — v1.26 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP507 | Región primaria | Plan regional de EC2/EBS en us-east-1; bloquear desviaciones no aprobadas. |
| AP508 | Certificado y CloudFront | Mantener certificado de distribución us-east-1, S3 privado/OAC; no tratar CloudFront global como región EC2. |
| AP509 | Diez usuarios iniciales | Prueba con hasta 10 cuentas ficticias aisladas; no convertir en límite funcional de altas. |
| AP510 | Sesiones por cuenta | Conservar máximo 5; no confundir cuentas con conexiones ni usuarios concurrentes. |
| AP511 | Carga base 24/7 | Presupuestar todas las horas del mes; sin apagado programado para cuadrar costo. |
| AP512 | Caída EC2 | Reconocer punto único de fallo; no declarar 100% disponibilidad. |
| AP513 | AMI ARM | Verificar arquitectura ARM64 en instancia/AMI antes de aprobar. |
| AP514 | Imágenes Docker ARM | Construir/verificar manifest linux/arm64 y ejecutar servicios reales en ARM. |
| AP515 | Dependencias Node/DB/Redis | Comprobar dependencias nativas y persistencia en ARM. |
| AP516 | ONNX y STT ARM | Medir paridad/latencia/RSS de modelos candidatos en ARM, no sustituir con benchmark x86. |
| AP517 | ARM incompatible | Bloquear plan, registrar causa y solicitar aprobación de alternativa. |
| AP518 | Saturación STT | Medir backpressure y disponibilidad de agenda manual; umbrales sujetos a aprobación. |
| AP519 | Costo mensual completo | Incluir todas partidas AWS, estado y entornos si aplican; no depender de créditos promocionales. |
| AP520 | Costo > 18 USD | No aprovisionar ni reducir backups/horario sin autorización. |
| AP521 | Terraform selección | No generar CDK/CloudFormation como IaC principal; Terraform confirmado. |
| AP522 | Estado Terraform | Cifrado, mínimo privilegio, bloqueo probado y secretos fuera de Git/planes públicos. |
| AP523 | Plan Terraform | Validar sintaxis, región, seguridad, costos y revisar cambios destructivos; plan no autoriza apply. |
| AP524 | Apply no autorizado | Impedir apply/destroy/import o cambios de estado sin autorización específica. |
| AP525 | Backup periódico | Programación cada 24 h; verificar que copia exitosa y cifrada existe fuera de EC2. |
| AP526 | Backup incompleto | Detectar falla y alertar; no contabilizar copia incompleta como éxito. |
| AP527 | Restore aislado | Comprobar integridad, esquema, permisos y versiones sin restaurar producción. |
| AP528 | Restore datos revocados | Reconciliar sesiones/vínculos revocados, historial borrado/expirado e idempotencia. |
| AP529 | RPO/RTO sin demostrar | No inferir cumplimiento de RPO 1 h/RTO 8 h por frecuencia de backup; bloquear gate producción pendiente. |
| AP530 | Entornos y pruebas | No asumir staging permanente ni cargar costos omitidos; exigir separación y evidencia antes de despliegue. |

## AP531–AP554 — v1.27 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP531 | EBS inicial | Plan gp3 cifrado de 20 GB iniciales; sin ampliación automática. |
| AP532 | Distribución EBS | Medir raíz, modelos, DB, WAL, Docker y temporales; no asumir distribución definitiva. |
| AP533 | Capacidad disco | Simular crecimiento y alertar antes de saturación; umbrales pendientes. |
| AP534 | Ampliación EBS | Exigir plan, costo y autorización; conservar integridad y datos. |
| AP535 | Retención 30 días | Configurar retención de respaldos 30 días y verificar dependencias de cadena; no aplicar a auditoría. |
| AP536 | Backup diario | Mantener copia cada 24 h aunque exista archivado complementario. |
| AP537 | RPO objetivo | Recuperar a último punto consistente externo con pérdida temporal máxima de 1 h en escenario probado. |
| AP538 | Solo copia diaria | No declarar cumplimiento de RPO con copia diaria aislada. |
| AP539 | WAL candidato | Evaluar backup base compatible y restauración PITR; herramienta candidata pgBackRest con S3 privado; selección definitiva pendiente. |
| AP540 | WAL faltante | Detectar cadena incompleta y bloquear declaración de recuperabilidad. |
| AP541 | Archivado retrasado | Alertar y registrar riesgo de superar 1 h; umbral técnico pendiente. |
| AP542 | Retención dependencias | No purgar una base o WAL requerido para restaurar puntos retenidos. |
| AP543 | Restore aislado | Probar pérdida de EC2 sin afectar producción; registrar transacciones y punto recuperado. |
| AP544 | Validación RTO | Medir duración real frente a objetivo máximo 8 h (v1.52), sin declarar gate aprobado sin evidencia. |
| AP545 | Revocaciones restauradas | No exponer sesiones o vínculos revocados; reconciliar o bloquear. |
| AP546 | Borrado restaurado | No resucitar historial expirado/borrado ni audio; demostrar reconciliación. |
| AP547 | t4g.small candidato | Evaluar 2 GB ARM real; no seleccionar automáticamente SKU. |
| AP548 | Carga mixta | Medir SO, DB, API, Redis, STT/NLU y backup simultáneos; preservar agenda manual. |
| AP549 | Presupuesto completo | Incluir 30 días de copias/WAL y pruebas AWS temporales, respetar 18 USD. |
| AP550 | Capacidad insuficiente | Detener y proponer alternativas; no reducir seguridad, retención o 24/7. |
| AP551 | Staging Docker | Aislar configuración, secretos, DB y usar datos sintéticos. |
| AP552 | Prueba temporal AWS | No crear recursos sin aprobación de alcance, costo, duración y plan. |
| AP553 | Limpieza staging | Verificar recursos facturables retirados según autorización; no destruir ajenos. |
| AP554 | Gate producción | Bloquear sin pruebas de RPO, RTO acordado, evidencia ARM, costo y aprobación. |

## AP555–AP578 — v1.28 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP555 | Candidato pgBackRest | Evaluar ARM64 y compatibilidad PostgreSQL/S3; sin selección definitiva automática. |
| AP556 | Carga de recuperación | Medir recursos de pgBackRest junto con API, DB, Redis y voz. |
| AP557 | Repositorio privado | Backup/WAL cifrado y privado; no exposición por frontend ni CloudFront. |
| AP558 | Permisos backup | Identidad mínima independiente del estado Terraform y frontend. |
| AP559 | PITR con pgBackRest | Probar último punto durable, WAL y RPO objetivo máximo 1 h. |
| AP560 | Cadena de respaldo | Preservar dependencias para ventana de 30 días; no purgar WAL requerido. |
| AP561 | Ensayo quincenal | Programar restauración cada 15 días en entorno aislado. |
| AP562 | Ensayo fallido | Registrar fallo, remediación y evidencia; no declarar RPO cumplido. |
| AP563 | Ensayo RTO | Medir recuperación frente al objetivo máximo 8 h (v1.52); sin evidencia no aprobar producción. |
| AP564 | Dominio existente | Solicitar nombre exacto y control; no inventar ni registrar dominio nuevo. |
| AP565 | TLS y subdominio | Validar origen, certificados, cookies y CORS/CSRF sin compartir sesión con otros subdominios. |
| AP566 | DNS no autorizado | No cambiar registros propios ni ajenos sin plan y aprobación. |
| AP567 | Estado S3 privado | Estado cifrado, acceso público bloqueado y versionado. |
| AP568 | Bloqueo de estado | Comprobar exclusión mutua y fallo seguro con dos operaciones concurrentes. |
| AP569 | Recuperación estado | Restaurar versión autorizada sin exponer valores sensibles. |
| AP570 | Estado por entorno | Separar claves/rutas y permisos; no permitir acceso cruzado. |
| AP571 | EBS inicial | Dos volúmenes gp3 cifrados 10 GB sistema y 10 GB datos. |
| AP572 | Falta montaje datos | No iniciar PostgreSQL contra directorio vacío del volumen raíz. |
| AP573 | Espacio ambos volúmenes | Medir sistema, Docker, modelos, datos, WAL y temporales antes de aprobar. |
| AP574 | Expansión EBS | No ampliar automáticamente; exigir plan y costo autorizados. |
| AP575 | Alertas 80/90/100 | Verificar configuración umbrales relativos a 18 USD (14.40/16.20/18.00). |
| AP576 | Alerta no es límite | No afirmar bloqueo de cargos ni apagar servicio automáticamente. |
| AP577 | Presupuesto integral | Incluir copias, WAL, versiones de estado y ambos EBS; no contratar si supera 18 USD. |
| AP578 | Gate de producción | Requerir evidencia de capacidad, restauración, RTO acordado, costo y autorización. |

## AP579–AP602 — v1.29 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP579 | Hosts independientes | Frontend y API usan dos hosts HTTPS distintos; nombres exactos pendientes. |
| AP580 | DNS no aprobado | No crear registros, certificados ni distribuciones sin autorización. |
| AP581 | CORS válido | Origen web autorizado, credenciales y preflight funcionan sin wildcard. |
| AP582 | CORS malicioso | Rechazar origen no autorizado, incluido subdominio vecino. |
| AP583 | Cookies host-only | Cookies API no se comparten con otros hosts ni se exponen a JS. |
| AP584 | CSRF entre hosts | Rechazar mutaciones/refresh sin Origin y token CSRF válidos. |
| AP585 | API sin CDN privada | No servir payload autenticado por caché compartida; autorización antes de 304. |
| AP586 | Cliente móvil | Usa host API HTTPS y conserva Bearer/SecureStore aprobados. |
| AP587 | CI pruebas | GitHub Actions corre gates de prueba, no despliega. |
| AP588 | CI sin credenciales | No acceso AWS producción, estado Terraform ni secretos en PR. |
| AP589 | CI manual no CD | No workflow de despliegue por workflow_dispatch ni publicación implícita. |
| AP590 | Despliegue manual | Exigir aprobación específica, evidencia SHA/digest, plan y rollback. |
| AP591 | AMI oficial | Verificar Ubuntu Server 24.04 LTS ARM64 y proveedor en us-east-1. |
| AP592 | Compatibilidad ARM | Probar Docker, DB, NLU/STT y dependencias en ARM64. |
| AP593 | Consumo agente | Medir sistema y monitoreo con carga en t4g.small candidata. |
| AP594 | Healthchecks internos | Comprobar disponibilidad y readiness sin exponer datos a externos. |
| AP595 | Fallo dependencia | Detectar fallo y no reportar readiness falsa. |
| AP596 | Logs operativos 15 días | Configurar retención/rotación y probar expiración aplicable. |
| AP597 | Separación retención | No aplicar 15 días a auditoría, conversaciones, respaldos o artefactos CI. |
| AP598 | Logs privados | Ausencia de audio, OTP, tokens, expedientes, conversaciones y secretos. |
| AP599 | Acceso logs | Restringir acceso y proteger tránsito/reposo. |
| AP600 | Costo CloudWatch | Incluir agente, métricas, ingesta, retención, consultas y alarmas en 18 USD. |
| AP601 | Alertas presupuesto | Mantener 80/90/100 sin apagado automático. |
| AP602 | Pendientes conservados | No seleccionar nombres, AMI ID, validación del RTO máximo 8 h (v1.52), alarma técnica ni SKU definitivo sin evidencia y aprobación. |

## AP603–AP626 — v1.30 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP603 | Auditoría 365 días | Conservar la evidencia dentro de su ventana de 365 días, aplicar expiración controlada según política aprobada. |
| AP604 | Auditoría independiente | Purga de cita no elimina por cascada auditoría vigente. |
| AP605 | Auditoría minimizada | No guardar secretos ni copiar payloads privados innecesarios. |
| AP606 | Cita eliminada reciente | Antes de 90 días no es elegible para purga ordinaria. |
| AP607 | Cita eliminada elegible | Tras 90 días verificar estado, versión e impedimentos antes de purga controlada. |
| AP608 | Cita cancelada | Cancelar no inicia plazo de purga de cita eliminada. |
| AP609 | Restauración previa | Propietario autorizado puede restaurar antes de purga, sujeto al contrato y validaciones. |
| AP610 | Restauración concurrente | Serializar con purga; no eliminar cita restaurada ni restaurar cita purgada. |
| AP611 | Nueva eliminación | Nueva eliminación vigente inicia nueva ventana de 90 días. |
| AP612 | Purga sin autorización | No ejecutar proceso destructivo fuera del procedimiento autorizado. |
| AP613 | Purga repetida | Reintento idempotente, sin afectar otros propietarios ni otras entidades. |
| AP614 | Relaciones históricas | No romper referencias necesarias ni purgar dependencias fuera de alcance aprobado. |
| AP615 | Restauración backup | Reconciliar supresiones y no reactivar datos purgados. |
| AP616 | Snapshot offline obsoleto | Revalidar y no recrear cita purgada ni mostrarla mediante caché o búsqueda. |
| AP617 | Retenciones independientes | Conservar logs 15 días, NLU 30 días y backups 30 días sin confundir con auditoría. |
| AP618 | GHCR privado | Imagen no accesible públicamente; validar identidad y permisos de lectura. |
| AP619 | Publicación manual | Solo operador autorizado publica digest verificado; CI no publica. |
| AP620 | Imágenes ARM64 | Verificar arquitectura, escaneo y provenance antes de entrega. |
| AP621 | Rollback de imagen | Seleccionar digest aprobado previo sin depender de etiqueta mutable. |
| AP622 | Healthcheck 300 s | Programar comprobaciones internas cada 5 minutos y probar fallos. |
| AP623 | Correo técnico Resend | Enviar alerta sanitizada a destinatario autorizado según umbral aprobado. |
| AP624 | Caída del emisor | No declarar alerta entregada ante fallo EC2/Resend; evaluar detección independiente. |
| AP625 | Monorepo | Módulos web/móvil/backend/ML/infra y compartidos con fronteras claras y CI solo pruebas. |
| AP626 | Presupuesto y pendientes | Costear auditoría, imágenes y monitoreo; conservar validación del RTO máximo 8 h (v1.52), subdominios, umbrales y políticas técnicas pendientes. |

## AP627–AP650 — v1.31 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP627 | Gestor pnpm | Usar pnpm aprobado y lockfile reproducible; no instalar otro gestor por inferencia. |
| AP628 | Workspaces nativos | No agregar Nx, Turborepo ni otro orquestador; probar dependencias entre paquetes. |
| AP629 | Instalación congelada | Fallo si el lockfile no coincide en CI; no actualizar dependencias silenciosamente. |
| AP630 | Filtrado de tareas | No omitir pruebas de contratos ni paquetes dependientes afectados. |
| AP631 | Compatibilidad móvil | Validar resolución de módulos Expo/Metro y dependencias nativas con pnpm. |
| AP632 | Repositorio privado | Verificar visibilidad privada antes de publicación autorizada; no subir datos reales o secretos. |
| AP633 | CI restringido | CI solo prueba; no publica imágenes ni despliega o limpia producción. |
| AP634 | Prisma en infraestructura | Dominio y clientes no importan cliente DB ni credenciales. |
| AP635 | Prisma migraciones | Ensayar migración y recuperación local antes de ejecutar producción manualmente. |
| AP636 | Prisma aislamiento | Constraints y consultas autorizadas rechazan cruces de propietario. |
| AP637 | Prisma concurrencia | Aprobación, outbox y mutación conservan atomicidad bajo carreras. |
| AP638 | SQL seguro | SQL explícito parametrizado y revisado; ORM no sustituye permisos. |
| AP639 | Prisma ARM64 | Comprobar cliente, dependencias y recursos con carga conjunta real. |
| AP640 | PyTorch inicialización | Entrenar NLU desde pesos aleatorios, sin modelo NLU preentrenado. |
| AP641 | Dataset reproducible | Conservar splits, semillas, hashes y baseline sin usar conversaciones reales por inferencia. |
| AP642 | ONNX evaluación | Exportar como experimento y comparar salidas contra referencia PyTorch. |
| AP643 | ONNX paridad funcional | Verificar intención, entidades, rechazo y propuestas confirmables sin alterar contrato. |
| AP644 | ONNX rendimiento ARM | Medir RAM, CPU y latencia en ARM con servicios concurrentes antes de elegir runtime. |
| AP645 | ONNX no aprobado | Reportar fallo y alternativas, sin promover ni cambiar arquitectura por inferencia. |
| AP646 | Tres estables GHCR | Proteger tres últimas versiones estables por orden aprobado, no etiquetas mutables. |
| AP647 | Activa antigua | Proteger digest activo aunque quede fuera de las tres últimas. |
| AP648 | Rollback protegido | No borrar referencias necesarias para rollback o despliegue en curso. |
| AP649 | Cleanup autorizado | Inventariar y dry-run; revalidar referencias antes de borrar manualmente, nunca desde CI. |
| AP650 | Pendientes y presupuesto | No fijar versiones, motor de inferencia, validación del RTO máximo 8 h (v1.52) o SKU final sin decisión/evidencia; mantener límite AWS 18 USD. |

## AP651–AP674 — v1.32 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP651 | Node major | Desarrollo, CI y runtime backend usan Node 24 LTS; parche fijado después de auditoría. |
| AP652 | Node ARM64 | Comprobar módulos nativos, Prisma y dependencias en linux/arm64. |
| AP653 | Node incompatible | Bloquear tarea afectada; no cambiar major ni stack sin autorización. |
| AP654 | Lockfile | Registrar versiones compatibles y reproducibles; no actualizar lockfile silenciosamente. |
| AP655 | Python auditoría | Seleccionar solo tras matriz PyTorch/ONNX/STT/ARM64 y evidencia. |
| AP656 | Python pendiente | No imponer versión ni entorno de entrenamiento antes de decisión. |
| AP657 | Entrenamiento pendiente | No entrenar ni transferir dataset por inferencia; preservar PyTorch desde cero. |
| AP658 | ONNX candidato | Exportación/paridad medida no equivale a aprobación de runtime. |
| AP659 | Markdown REST | Cada ruta documenta método, autorización, request, response y errores. |
| AP660 | Sin Swagger obligatorio | No exigir OpenAPI ni publicar Swagger por inferencia. |
| AP661 | Contrato sincronizado | Cambios de esquema/ruta actualizan documentación y pruebas; detectar divergencias. |
| AP662 | Zod compartido | Esquemas portables sin secretos, Prisma ni imports del servidor. |
| AP663 | Validación backend | Solicitud inválida rechazada aunque cliente omita validación. |
| AP664 | Campos inesperados | Mutaciones sensibles rechazan campos desconocidos y autoridad proporcionada por cliente. |
| AP665 | Validación y permisos | Payload válido con ID de otro propietario sigue rechazado. |
| AP666 | Respuesta privada | Proyección y validación no exponen atributos privados fuera de permiso. |
| AP667 | Vitest web | Ejecutar pruebas unitarias de UI/contratos y registrar resultado real. |
| AP668 | Vitest backend | Ejecutar pruebas unitarias e integración de DB/Redis según alcance. |
| AP669 | Jest Expo | Pruebas móviles con configuración Expo y mocks delimitados. |
| AP670 | Playwright | Probar flujos web reales, incluidos errores y revocación; no simular PASS. |
| AP671 | Móvil real | No confundir mocks Jest con pruebas de dispositivo, Maestro E2E confirmado v1.33. |
| AP672 | CI solo pruebas | GitHub Actions no publica, despliega ni recibe credenciales productivas. |
| AP673 | Evidencia | Runner no disponible se registra NO EJECUTADA; no inventar cobertura. |
| AP674 | Pendientes intactos | Conservar validación del RTO máximo 8 h (v1.52), dominios, SKU, entorno entrenamiento, versiones exactas y presupuesto AWS 18 USD. |

## AP675–AP698 — v1.33 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP675 | Vite | Frontend estático React/TypeScript/Vite; no introducir SSR ni Next.js. |
| AP676 | Vite rutas | Recarga directa de ruta válida funciona y API conserva respuestas de contrato independientes. |
| AP677 | Vite secretos | Build y variables públicas no contienen credenciales ni claves privadas. |
| AP678 | Versiones | Auditar compatibilidad Node 24/pnpm/React/Vite antes de fijar versiones. |
| AP679 | UI web pendiente | No instalar ni elegir librería web sin autorización. |
| AP680 | UI móvil pendiente | No instalar ni elegir librería móvil sin autorización. |
| AP681 | UI accesible | Mantener criterios accesibilidad y tema en cualquier alternativa candidata. |
| AP682 | Query servidor | Datos remotos gestionados por Query y backend, sin copia autoritativa Zustand. |
| AP683 | Zustand interfaz | Filtros y estado de UI no actúan como prueba de permisos. |
| AP684 | Aislamiento store | Cambio de propietario no muestra estado privado del propietario previo. |
| AP685 | Revocación | Invalidar estado de interfaz/caché pertinentes y descartar respuestas tardías. |
| AP686 | Sin persist web | Zustand/Query no escriben información privada ni tokens en almacenamiento navegador. |
| AP687 | Offline móvil | Snapshot/cola cifrados independientes del store visual; conservar expiración y sync. |
| AP688 | Revalidación | ETag y cache hit no eluden permisos ni revocación. |
| AP689 | ESLint | Errores lint impiden gate; no silenciar reglas para aparentar éxito. |
| AP690 | Prettier | Comprobación de formato reproducible, sin reescrituras fuera de alcance. |
| AP691 | TS estricto | Typecheck strict detecta tipos inválidos; no reducir exigencia para pasar. |
| AP692 | CI | GitHub Actions solo pruebas y calidad, sin credenciales de producción ni despliegue. |
| AP693 | Maestro | Flujos E2E móviles con fixtures sintéticos y evidencia real. |
| AP694 | Maestro permisos | Prueba de aislamiento y acceso denegado con interfaz real. |
| AP695 | Maestro offline | Probar desconexión/reconexión, conflictos y caducidad según alcance. |
| AP696 | Físicos | Verificar biometría, micrófono, SecureStore, push y suspensión en dispositivos reales. |
| AP697 | Evidencias | No almacenar secretos/datos reales; si runner no disponible registrar NO EJECUTADA. |
| AP698 | Pendientes | Conservar UI web/móvil, entrenamiento, validación del RTO máximo 8 h (v1.52), dominios, versiones y presupuesto sin resolverlos por inferencia. |

## AP699–AP722 — v1.34 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP699 | Router elegido condicionado | React Router sujeto a auditoría; si falla, solicitar decisión, no sustituir automáticamente. |
| AP700 | Auditoría router | Evaluar compatibilidad, bundle, rutas, errores y accesibilidad con criterios reproducibles. |
| AP701 | Recarga web | Acceso directo a ruta válida conserva SPA y no transforma API en HTML. |
| AP702 | Guard web | Manipulación URL/guard no concede permisos backend. |
| AP703 | Navegación móvil | React Navigation compatible con Expo Android/iOS; no introducir Expo Router. |
| AP704 | Deep link móvil | Revalidar sesión y ámbito antes de mostrar cita; enlace revocado no expone información. |
| AP705 | Historial móvil | Cambio de cuenta/vínculo o logout impide regresar a pantalla privada anterior. |
| AP706 | Formulario válido | React Hook Form y Zod validan campos compartidos, modalidad y límites. |
| AP707 | Formulario manipulado | Backend rechaza entrada inválida aunque cliente omita Zod. |
| AP708 | Borrador | No persistir formulario privado web; solo cola cifrada móvil autorizada. |
| AP709 | Axios origen | Credenciales solo a host API autorizado; no filtrar en logs o redirecciones. |
| AP710 | Axios web | Cookies HttpOnly, CORS, CSRF y ETag mantienen reglas previas. |
| AP711 | Axios móvil | Access RAM y refresh SecureStore; revocación elimina acceso online. |
| AP712 | Refresh concurrente | Peticiones concurrentes usan un refresh por sesión; sin bucle ni reintentos infinitos. |
| AP713 | Mutación ambigua | No duplicar acciones ante timeout; verificar idempotencia/estado. |
| AP714 | Respuesta tardía | Descartar respuesta de contexto anterior aunque llegue 200/304. |
| AP715 | Cobertura inferior | Global inferior a 80% bloquea gate. |
| AP716 | Crítico ausente | Cobertura superior a 80% no permite aprobar escenario crítico omitido, fallido o no ejecutado. |
| AP717 | Cobertura trazable | Reportar alcance, denominadores, exclusiones y resultados por módulo sin manipulación. |
| AP718 | Idiomas UI | Web y móvil disponen de textos de interfaz y errores en español e inglés. |
| AP719 | Mensajes sistema | Avisos, correos y accesibilidad usan traducción aprobada sin revelar detalles privados. |
| AP720 | Datos originales | Cambiar idioma no altera expediente, categorías, fechas persistidas, permisos o zona. |
| AP721 | NLU idioma | No afirmar comprensión inglesa no validada; ofrecer alternativa manual y preservar español MX. |
| AP722 | Pendientes | No dar por superadas auditorías de UI y router, planificación de fase posterior NLU inglés, entrenamiento, validación del RTO máximo 8 h (v1.52), subdominios u otros pendientes por inferencia. |

## AP723–AP746 — v1.35 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP723 | Librería i18n | Utilizar i18next y react-i18next en web/móvil tras auditoría de versiones. |
| AP724 | Idioma inicial | Instalación o dispositivo sin preferencia inicia en es-MX aunque idioma del sistema sea inglés. |
| AP725 | Cambio de idioma | Cambiar español/inglés localiza UI, errores y accesibilidad sin mutar datos. |
| AP726 | Independencia | Cambiar idioma en dispositivo A no modifica B ni sincroniza por cuenta. |
| AP727 | Persistencia segura | No usar LocalStorage/sessionStorage ni persistencia de datos privados web; mecanismo pendiente se valida antes de implementar. |
| AP728 | Recursos offline | Recursos de interfaz bilingües disponibles en móvil sin conexión, sin invocar NLU offline. |
| AP729 | Traducción incompleta | Detectar claves ausentes en pruebas; fallback controlado es-MX sin exponer secretos. |
| AP730 | Datos originales | Categorías, nombres, expedientes y motivos no se traducen automáticamente. |
| AP731 | Formato temporal | Localización respeta AM/PM, lunes, zona e instantes existentes. |
| AP732 | NLU español | Comando español funciona con interfaz inglesa bajo los mismos permisos y confirmaciones. |
| AP733 | Inglés NLU | Avisar limitación localizada; no prometer NLU/STT/TTS inglés en MVP. |
| AP734 | Entrada no comprendida | No completar campos ni mutar datos mediante suposiciones o traducción externa. |
| AP735 | Fase posterior | No entrenar/desplegar inglés sin autorización y criterios nuevos. |
| AP736 | Líneas | Cobertura global líneas inferior a 80% bloquea gate. |
| AP737 | Funciones | Cobertura global funciones inferior a 80% bloquea gate. |
| AP738 | Ramas | Cobertura global ramas inferior a 80% bloquea gate. |
| AP739 | Sentencias | Cobertura global sentencias inferior a 80% bloquea gate. |
| AP740 | Críticos | Cuatro métricas superiores al mínimo no compensan crítico faltante/fallido/no ejecutado. |
| AP741 | Agregación | Combinar denominadores por métrica y evitar duplicación de código compartido; exclusiones justificadas. |
| AP742 | Versión exacta | Rechazar dependencia directa con rango flotante o versión no auditada. |
| AP743 | Lockfile pnpm | Instalación congelada falla ante incoherencia manifiesto/lockfile. |
| AP744 | Dependencias Python/Terraform | Registrar mecanismos de bloqueo compatibles sin inventar versiones ni herramienta Python. |
| AP745 | Actualización | Cambio de dependencia requiere auditoría, rama feature, evidencia de seguridad y regresión; sin publicación automática. |
| AP746 | Pendientes | Conservar auditorías UI y React Router, entrenamiento, Python concreto, validación del RTO máximo 8 h (v1.52), subdominios y demás decisiones no resueltas. |

## AP747–AP770 — v1.36 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP747 | Locale inglés | Interfaz en-US disponible en web y móvil, sin cambiar español predeterminado es-MX. |
| AP748 | Preferencias | Cambiar a en-US en A no modifica B ni datos del usuario. |
| AP749 | Formatos | en-US mantiene lunes, AM/PM y zona aprobados, sin cambiar instantes. |
| AP750 | NLU | Interfaz en-US no habilita NLU/STT/TTS inglés en MVP. |
| AP751 | Auditoría periódica | Planificar evidencia cada 15 días; no declarar realizada sin reporte. |
| AP752 | Vulnerabilidad crítica | Detección dispara auditoría sin esperar al ciclo. |
| AP753 | Alcance auditoría | Revisar directas/transitivas, lockfiles, imágenes y componentes aplicables. |
| AP754 | Sin actualizaciones automáticas | Una alerta no autoriza instalar, modificar, publicar ni desplegar. |
| AP755 | Registro de auditoría | Registrar fuente, fecha, exposición, versiones, propuesta y evidencia. |
| AP756 | Vitest V8 | Instrumentar web/backend con V8 según configuración verificada. |
| AP757 | Jest Istanbul | Instrumentar móvil con cobertura compatible Istanbul, sin inventar compatibilidad. |
| AP758 | Mapeo de fuentes | Verificar sourcemaps, rutas y elementos instrumentados por métrica. |
| AP759 | Código duplicado | Una fuente compartida probada en dos workspaces no se cuenta dos veces. |
| AP760 | Agregación | Calcular cobertura por elementos únicos y denominadores válidos, no promedio de porcentajes. |
| AP761 | Incompatibilidad | Bloquear gate ante mapas incompatibles o resultados no verificables. |
| AP762 | Cuatro métricas | Cada métrica global JS/TS alcanza 80% individualmente, no excluir código crítico. |
| AP763 | Escenarios críticos | Crítico faltante o fallido bloquea gate aunque cobertura sea alta. |
| AP764 | Android auditoría | Documentar compatibilidad Expo/RN, dependencias y seguridad antes de elegir mínimo. |
| AP765 | Android físico | Validar cámara solo si está en alcance, micrófono, biometría, push y offline cifrado según requisitos. |
| AP766 | iOS pendiente | No seleccionar versión mínima de iOS por inferencia. |
| AP767 | Navegadores | Registrar versiones estables vigentes de Chrome, Edge, Firefox y Safari a fecha de release. |
| AP768 | Safari/Edge | No equiparar motores de Playwright con evidencia de cada navegador real. |
| AP769 | Compatibilidad crítica | No declarar soporte si faltan pruebas críticas por plataforma; revalidar ante cambios. |
| AP770 | Pendientes | Preservar auditorías UI y React Router, Python, entrenamiento, validación del RTO máximo 8 h (v1.52), dominios, configuración agregador y demás decisiones abiertas. |

## AP771–AP794 — v1.37 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP771 | Benchmark API | Medir por operación; no aprobar p95 sin resultados y umbrales autorizados. |
| AP772 | Carga k6 | Definir escenarios reproducibles sintéticos para hasta 10 usuarios iniciales; registrar configuración y métricas. |
| AP773 | Carga mixta | Medir API manual junto con voz, DB, Redis, workers y respaldo; evaluar degradación y recursos. |
| AP774 | Entorno y costos | No extrapolar staging local a EC2; pruebas AWS solo temporales autorizadas; evaluar límite USD 18. |
| AP775 | Latencia ML | Separar espera en cola, procesamiento STT/NLU y tiempo total. |
| AP776 | Concurrencia global | Solicitudes simultáneas de dos cuentas no ejecutan más de una operación STT/NLU global. |
| AP777 | Secuencia voz | STT y NLU secuenciales sin ocupar dos plazas ni interbloquear; liberación antes de diálogo. |
| AP778 | Cola acotada | Una vez alcanzada capacidad aprobada, rechazar explícitamente sin crecimiento ilimitado ni mutación. |
| AP779 | Aislamiento cola | No mostrar datos, identidad ni posición de otras cuentas; revalidar sesión/propietario. |
| AP780 | Revocación y caducidad | Descartar trabajo no autorizado antes de ejecutar o responder; no ampliar vigencia de propuesta. |
| AP781 | Fallos de procesamiento | Cancelar/recuperar y liberar plaza sin ejecución duplicada; limpiar audio temporal. |
| AP782 | Continuidad manual | Saturación NLU/STT no bloquea por diseño operaciones de agenda manual; medir evidencia. |
| AP783 | WCAG 2.2 AA | Verificar criterios aplicables web en ambos temas e idiomas, con evidencia manual/automática. |
| AP784 | Accesibilidad móvil | Probar TalkBack/VoiceOver, texto adaptable, semántica, objetivos táctiles y navegación real. |
| AP785 | Autenticación accesible | OTP, errores, foco no oculto y confirmaciones accesibles sin obligar voz/arrastre/color. |
| AP786 | Auditoría herramientas | Registrar compatibilidad, versión, licencia y alcance de ZAP, Semgrep, Gitleaks y Trivy antes de instalar. |
| AP787 | ZAP staging | DAST activo solo en entorno aislado autorizado con datos sintéticos; sin producción ni terceros. |
| AP788 | SAST y secretos | Semgrep y Gitleaks cubren código y secretos con evidencias redactadas; no exponer credenciales. |
| AP789 | Trivy | Examinar componentes, imágenes y config según alcance auditado; hallazgo crítico o alto verdadero no resuelto bloquea gate vigente (v1.38). |
| AP790 | CI seguridad | CI no recibe credenciales productivas ni publica/despliega; no aprobar por ausencia de hallazgos. |
| AP791 | 4G/Wi-Fi | Probar latencia/pérdida y transición de red con métricas de bytes, error y tiempo por perfil. |
| AP792 | Reconexión | Revalidar permisos/versiones, refresh coordinado y evitar duplicar mutaciones o reintentos infinitos. |
| AP793 | Offline y voz | Conservar snapshot móvil cifrado con vigencia 168 h; NLU/STT no disponibles offline; web sin persistencia privada. |
| AP794 | Pendientes | Preservar SLO, validación del RTO máximo 8 h (v1.52), iOS, auditorías UI y React Router, entrenamiento y detalles técnicos pendientes de cola; capacidad y espera confirmadas v1.38; no afirmar ejecución. |

## AP795–AP818 — v1.38 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP795 | Capacidad global | Con una activa y 20 pendientes, rechazar nueva admisión sin superar 21 trabajos admitidos. |
| AP796 | Admisión concurrente | Dos ingresos simultáneos para último cupo no admiten más de 20 pendientes. |
| AP797 | Concurrencia entre servicios | STT y NLU no ejecutan simultáneamente dos trabajos activos aun con workers diferentes. |
| AP798 | Vencimiento de cola | Al alcanzar 60 s desde admisión sin iniciar, vencer, limpiar y no ejecutar. |
| AP799 | Carrera de promoción/expiración | Validar reloj servidor y estado de modo atómico; vencida no se promueve. |
| AP800 | Reconexión | Reconectar o repetir la consulta de estado no reinicia temporizador ni duplica solicitud. |
| AP801 | Equidad | Usuario con muchas solicitudes no monopoliza el servicio frente a otro elegible; criterio cuantitativo por definir y comprobar. |
| AP802 | Identidad equitativa | Varias sesiones/propietarios de un usuario no multiplican su identidad de planificación. |
| AP803 | Aislamiento | Solicitar estado o cancelar trabajo ajeno no revela identidad, datos ni actividad de terceros. |
| AP804 | Cancelar pendiente | Eliminar de espera atómicamente; liberar cupo, limpiar temporales e impedir ejecución. |
| AP805 | Cancelar activa segura | Solicitar interrupción cooperativa; liberar plaza solo tras fin efectivo del trabajo. |
| AP806 | Activa no interrumpible | Informar estado real, suprimir resultados cancelados, mantener plaza hasta cese efectivo. |
| AP807 | Carrera cancelar/despachar | No ejecutar trabajo pendiente cancelado ni liberar dos veces un cupo. |
| AP808 | Audio y expiración | Limpiar audio en cancelación/vencimiento/error; no almacenar grabación en historial ni logs. |
| AP809 | Revocación y permisos | Validar identidad, alcance y permisos antes de iniciar y entregar resultado. |
| AP810 | Cancelación y mutaciones | No confirmar propuestas canceladas; cancelar procesamiento no deshace una mutación ya comprometida. |
| AP811 | Separación temporizadores | 60 s de espera, 60 s máximo audio, 60 s máximo procesamiento activo y 5 min vigencia propuesta independientes (v1.39). |
| AP812 | Continuidad | Saturación y cancelaciones NLU/STT no deben bloquear agenda manual; k6 y evidencia de recursos. |
| AP813 | Bloqueo crítico | Hallazgo crítico real no resuelto impide publicación y despliegue. |
| AP814 | Bloqueo alto | Hallazgo alto real no resuelto impide publicación y despliegue incluso con cobertura aprobada. |
| AP815 | Falso positivo | Exigir evidencia y revisión humana antes de descartar; no reclasificar un riesgo real como falso positivo. |
| AP816 | axe-core con Playwright | Automatizar casos web de ambos temas/idiomas e incluir estados de cola y formularios; registrar hallazgos. |
| AP817 | Revisión manual web | Verificar criterios WCAG 2.2 AA no automatizables: foco, teclado, lector de pantalla y alternativas. |
| AP818 | Revisión manual móvil | Probar TalkBack/VoiceOver y estados críticos en dispositivos físicos; axe-core web no sustituye verificación nativa. |

## AP819–AP842 — v1.39 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP819 | Cuota usuario | Con 5 pendientes de una cuenta, rechazar sexta pendiente aunque haya capacidad global. |
| AP820 | Cuota entre sesiones | Cinco pendientes repartidas entre sesiones y propietarios de una misma cuenta agotan su cuota. |
| AP821 | Activa independiente | Una activa del usuario y 5 pendientes son admisibles si existe capacidad global; no contar activa como pendiente. |
| AP822 | Global y local | Rechazar admisión al alcanzar 20 pendientes globales, aunque cuota individual libre. |
| AP823 | Carrera cuota individual | Ingresos simultáneos al último cupo individual no exceden 5. |
| AP824 | Benchmark equidad | Comparar candidatos con usuarios elegibles, carga desigual, voz/texto, expiraciones, recursos y métricas reproducibles; no seleccionar sin evidencia. |
| AP825 | Timeout activo | Al alcanzar 60 s desde inicio, impedir uso del resultado tardío y activar interrupción segura. |
| AP826 | STT y NLU secuencial | Un mismo trabajo no reinicia presupuesto activo entre etapas ni ocupa dos plazas. |
| AP827 | Separación de relojes | Espera 60 s, ejecución 60 s, audio 60 s y propuesta 5 min son independientes. |
| AP828 | Timeout sin cese | No despachar otro trabajo hasta verificar cese efectivo de la activa vencida. |
| AP829 | Redis atomicidad | Probar admisión, promoción, cancelación y expiración concurrentes preservando todos los límites. |
| AP830 | Redis no disponible | Fallar cerrado en nuevos trabajos NLU/STT y preservar agenda manual. |
| AP831 | Evicción e inconsistencias | No permitir que expulsión o pérdida de claves habilite ejecución concurrente ni falsos cupos. |
| AP832 | Worker obsoleto | Resultado de generación previa no crea propuesta ni libera plaza de sucesor. |
| AP833 | Reinicio pendiente | Descartar pendientes de texto y voz interrumpidas sin replay. |
| AP834 | Reinicio activa | Invalidar ejecución interrumpida, limpiar temporales y descartar resultado tardío; no reanudar. |
| AP835 | Reinicio y persistencia | No revertir ni duplicar mutaciones previamente comprometidas ni borrar auditoría vigente. |
| AP836 | Nuevo comando | Solicitar nueva instrucción explícita tras reinicio; reconexión no reenvía automáticamente. |
| AP837 | Polling autenticado | Estado solo accesible a identidad y alcance autorizados; ninguna exposición de terceros. |
| AP838 | Polling sin mutaciones | Consultas adaptativas no reinician TTL ni crean solicitudes adicionales. |
| AP839 | Polling terminal | Detener consultas recurrentes cuando finaliza el trabajo o se revoca sesión. |
| AP840 | Polling red inestable | Pausar sin red, revalidar al volver, deduplicar consultas y medir consumo. |
| AP841 | Accesibilidad de estados | Presentar estados y errores con texto, foco y lectores de pantalla, no solo color. |
| AP842 | Capacidad mixta | k6 con agenda manual y cola saturada, medir CPU/RAM, tiempos, rechazos y continuidad; sin declarar SLO aprobado. |

## AP843–AP866 — v1.40 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP843 | Polling intervalo mínimo | Con polling habilitado, comprobar intervalo configurado de al menos 1 s y deduplicación. |
| AP844 | Polling intervalo máximo | Intervalo periódico habilitado no supera 5 s según estado; suspensión por conectividad/visibilidad no equivale a intervalo activo. |
| AP845 | Polling reconexión | Revalidar estado autorizado tras reconectar sin reenviar comando ni reiniciar temporizadores. |
| AP846 | Polling revocación | Detener consultas y retirar datos técnicos cuando pierde acceso; rechazar IDs de terceros. |
| AP847 | Terminal TTL | Retener metadatos terminales 15 min desde transición, sin extenderlo al consultar. |
| AP848 | Terminal expirado | Estado técnico expirado no implica éxito ni replay; reconciliar fuente autorizada si procede. |
| AP849 | TTL independiente | 15 min no prolonga propuesta de 5 min ni retención de historial o auditoría. |
| AP850 | Metadatos mínimos | No contienen audio, texto privado, credenciales ni datos de otros usuarios. |
| AP851 | Lua evaluación concurrencia | Probar últimas plazas simultáneas, promoción y cancelación sin exceder límites. |
| AP852 | Lua fallo parcial | Inyectar error en script; evitar asumir rollback, reconciliar de forma segura. |
| AP853 | Lua recursos | Medir scripts acotados, latencia Redis y efecto sobre agenda manual bajo carga. |
| AP854 | Fencing | Resultado de intento obsoleto no libera plaza ni publica propuesta. |
| AP855 | Reintento transitorio | Un error seguro y autorización vigente permite como máximo un reintento dentro del plazo original. |
| AP856 | Reintento límite | Segundo error no dispara tercer intento. |
| AP857 | Reintento temporizador | Reintento no reinicia 60 s activos ni libera plaza mientras otro intento siga vivo. |
| AP858 | Reintento prohibido | No reintentar cancelación, revocación, expiración, fallo definitivo o efecto incierto. |
| AP859 | Reinicio sin replay | Reinicio descarta trabajos pendientes/activos, incluso si podrían tener reintento disponible. |
| AP860 | Redis indisponible NLU | No admitir ni despachar sin verificar invariantes y cese de worker. |
| AP861 | Redis degradación manual | Evaluar operación por operación; bloquear si no se puede probar autenticación, autorización o restantes controles. |
| AP862 | Redis recuperación | Reconciliar estado y generación sin recuperar trabajos interrumpidos ni aplicar mutaciones duplicadas. |
| AP863 | Audio frontera bytes | Tras especificar unidad MB, aceptar por tamaño en límite exacto y rechazar un byte por encima; otros controles siguen vigentes. |
| AP864 | Audio longitud falsa | Contabilizar bytes reales aun sin Content-Length o si difiere; cortar exceso sin agotar recursos. |
| AP865 | Audio duración independiente | Rechazar audio mayor a 60 s aunque no exceda 10 MB y exceso de bytes aunque dure menos de 60 s. |
| AP866 | Audio limpieza y carga | Probar limpieza tras transcripción, error, timeout, rechazo y reinicio; medir picos RAM/disco con cola y agenda manual, sin afirmar capacidad no probada. |

## AP867–AP890 — v1.41 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP867 | WebM Opus | Probar captura, decodificación y STT por cliente; habilitar solo si compatible. |
| AP868 | WAV | Probar perfil WAV real y rechazar contenedores inválidos o códec no aprobado. |
| AP869 | M4A AAC | Probar captura/decodificación nativa iOS y demás clientes sin prometer compatibilidad. |
| AP870 | Formato falsificado | Validar contenido real; no confiar en MIME o extensión; rechazar sin ejecutar comandos. |
| AP871 | Normalización benchmark | Comparar perfiles con métricas calidad, CPU, RAM y latencia; no fijar valores sin evidencia. |
| AP872 | Entidades STT | Medir errores de fechas, nombres ficticios, negaciones y comandos con ruido/acento. |
| AP873 | Vosk ARM64 | Evaluar modelo español, licencia, memoria, latencia, calidad y plazo de 60 s; no afirmar selección. |
| AP874 | Streaming sin disco | Inspeccionar proxy, aplicación y decoder; no escribir grabaciones ni temporales en disco. |
| AP875 | Streaming sin Redis | Verificar claves y persistencia de Redis contienen únicamente metadatos y nunca audio. |
| AP876 | Buffers acotados | Probar límites individuales/globales y backpressure bajo carga sin agotar RAM. |
| AP877 | Cola de audio | No acumular grabaciones completas de 20 pendientes ni procesar más de una operación activa. |
| AP878 | Bytes incrementales | Rechazar exceso de 10 MB medido en bytes reales sin confiar en Content-Length; unidad exacta pendiente. |
| AP879 | Duración y expansión | Rechazar más de 60 s de audio decodificado y expansión insegura aunque bytes comprimidos sean válidos. |
| AP880 | Limpieza exitosa | Liberar audio inmediatamente tras transcribir sin incluirlo en historial, logs, dataset o backups. |
| AP881 | Limpieza fallo | Liberar buffers ante cancelación, error, desconexión, timeout o reinicio; no replay. |
| AP882 | Reintento audio | Reintentar como máximo una vez si seguro y dentro de plazo original, sin recuperar audio eliminado. |
| AP883 | Longitud experimental | Evaluar caracteres bytes tokens y memoria; 128 tokens no se trata como límite de producto aprobado. |
| AP884 | Texto excesivo | Tras fijar límites, rechazar entrada excesiva sin truncar ni ejecutar subconjunto. |
| AP885 | Cinco instrucciones | Evaluar segmento válido con cinco instrucciones y rechazo/clarificación si supera límite, sin ejecución parcial. |
| AP886 | Comparación dataset | Comparar plantillas, ejemplos manuales ficticios y estrategia mixta antes de construir corpus. |
| AP887 | Anotación | Evaluar BIO, offsets, ambigüedad, negación y cobertura con revisión documentada del propietario. |
| AP888 | Privacidad dataset | Excluir datos reales, conversaciones privadas y audio de producción. |
| AP889 | Split y reproducibilidad | Evitar fuga por plantillas/paráfrasis, vocabulario train, holdout congelado y semillas/hashes. |
| AP890 | Gate de construcción | No construir dataset definitivo ni entrenar antes de aprobación de estrategia, etiquetas y entorno; declarar pendientes. |

## AP891–AP914 — v1.42 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP891 | Tres candidatos | Plan incluye BiGRU, BiLSTM y Transformer compacto; ninguna elección definitiva. |
| AP892 | Pesos desde cero | Verificar inicialización aleatoria y ausencia de NLU/embeddings preentrenados en los tres candidatos. |
| AP893 | Baseline intención | Evaluar TF-IDF y regresión logística con IDF/vocabulario ajustados en train. |
| AP894 | Baseline entidades | Evaluar CRF con secuencias BIO y features sin fuga de validación/test. |
| AP895 | Comparación justa | Mismos grupos, contrato, corpus, presupuesto documentado y protocolo; registrar diferencias. |
| AP896 | Reproducibilidad | Registrar hashes, semillas, configuración, dependencias y hardware; reportar variación. |
| AP897 | CPU y RAM | Comparar latencia, tamaño y consumo bajo carga conjunta en ARM64 candidata; no afirmar viabilidad. |
| AP898 | ONNX | Comparar paridad con PyTorch; exportación no se vuelve obligatoria sin evidencia. |
| AP899 | Label Studio | Evaluar localmente con ejemplos ficticios, exportación y controles de acceso. |
| AP900 | Anotación propia | Evaluar JSONL y validadores sobre los mismos ejemplos con revisión del propietario. |
| AP901 | Calidad de anotación | Medir offsets, BIO, errores y esfuerzo; no exigir acuerdo entre revisores. |
| AP902 | Privacidad corpus | Excluir conversaciones privadas, audio de producción y expedientes reales. |
| AP903 | Proporciones | Determinar train/validación/test por tamaño, distribución y soporte; no fijar 70/15/15 por defecto. |
| AP904 | Grupos | No compartir familias, paráfrasis, duplicados o casos relacionados entre splits. |
| AP905 | Aumentación | Separar grupos antes de aumentar; no ajustar vocabulario ni IDF fuera de train. |
| AP906 | Holdout | Congelar test y OOD independiente; no retocar modelos con resultados de test. |
| AP907 | Clase desconocida | Evaluar clase OOD y rechazo por confianza calibrada sin elegir umbral anticipadamente. |
| AP908 | OOD estadístico | Evaluar métodos estadísticos candidatos con mismos grupos de validación y test. |
| AP909 | Falsos positivos OOD | Medir aceptación incorrecta y rechazo de comandos válidos, incluyendo casos próximos a clases conocidas. |
| AP910 | Rechazo seguro | Comando desconocido/ambiguo no genera mutación ni acción parcial; aclarar o rechazar. |
| AP911 | Métricas desglosadas | Comparar intención, entidad, operación y riesgo, soporte y error por categoría. |
| AP912 | Evaluación semántica | Medir fechas, negaciones, segmentación y roles con texto limpio y transcripciones. |
| AP913 | Gate crítico | Bloquear publicación por acción no autorizada o mutación sin confirmación aunque F1 sea alto. |
| AP914 | Aprobación de umbrales | No fijar metas numéricas finales ni seleccionar modelo, anotador, split o OOD sin evidencia y aprobación. |

## AP915–AP938 — v1.43 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP915 | Corpus inicial | Plan exige 5000 ejemplos únicos anotados y validados en total, no por clase; no material generado. |
| AP916 | Ampliación corpus | Proponer ampliación por errores, cobertura y curvas de aprendizaje con aprobación; no ampliar automáticamente. |
| AP917 | Integridad split | Mantener grupos independientes antes de aumentación y holdout/OOD congelados; no contar duplicados. |
| AP918 | Tokenización palabras | Comparar palabra con vocabulario ajustado solo en train; preservar offsets y entidades. |
| AP919 | Tokenización caracteres | Comparar caracteres con acentos y Unicode, sin pérdida de spans ni negaciones. |
| AP920 | Tokenización subpalabras | Entrenar segmentador solo en train; verificar ausencia de tokenizador y embeddings preentrenados. |
| AP921 | No truncamiento | Comando largo o no representable requiere aclaración/rechazo; no ejecutar parcialmente. |
| AP922 | Cinco semillas | Declarar cinco semillas distintas y reproducibles antes de cada experimento estocástico. |
| AP923 | Registro de semillas | Verificar semilla, dataset hash, código, configuración, entorno y orden de muestras. |
| AP924 | Variabilidad | Reportar cinco resultados individuales y media/variabilidad; no ocultar fallos ni elegir solo el mejor. |
| AP925 | Baseline determinista | Documentar invariancia cuando aplica, sin inventar variación; comparar protocolo y split. |
| AP926 | FP32 referencia | Medir resultado y consumo FP32 como referencia en entorno compatible. |
| AP927 | FP16 | Evaluar compatibilidad y calidad; documentar combinaciones no soportadas sin resultados ficticios. |
| AP928 | INT8 | Evaluar cuantización con calibración sin fuga de holdout ni test; comprobar spans y acciones críticas. |
| AP929 | Paridad | Comparar precisión, OOD, fechas, negación, recursos y riesgos; fallo crítico bloquea aunque sea más rápido. |
| AP930 | ONNX candidato | No asumir exportación o soporte ARM64; documentar paridad y runtime antes de seleccionar. |
| AP931 | S3 privado | Verificar bloqueo público, cifrado, versionado y segregación; runtime no puede publicar o borrar. |
| AP932 | Manifiesto | Vincular versiones de modelo/tokenizador/config/labels, hashes, dataset, semillas, métricas y aprobación. |
| AP933 | Hash discrepante | Bloquear carga y activación si objeto o manifiesto no coincide con referencia confiable. |
| AP934 | Presupuesto S3 | Incluir versiones, almacenamiento, peticiones y transferencia en límite USD 18; detener si no viable. |
| AP935 | Rollback modelos | Conservar artefactos activos y necesarios para rollback; no aplicar retención Docker automáticamente. |
| AP936 | Reentrenamiento manual | Sin trigger automático ni datos privados; exigir aprobación explícita de dataset y experimento. |
| AP937 | Evaluación completa | Bloquear promoción hasta evaluación, evidencia crítica y aprobación humana independientes. |
| AP938 | Entrega manual | CI no publica ni activa modelos; conservar versión anterior y rollback manual verificado. |

## AP939–AP962 — v1.44 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP939 | Semillas reproducibles | Generar cinco valores distintos con método/entrada versionados y reproducir lista idéntica. |
| AP940 | Lista congelada | Fijar hash y orden antes de experimentar; impedir cambios basados en métricas. |
| AP941 | Comparabilidad | Usar lista común y splits congelados entre configuraciones comparables; reportar cada resultado. |
| AP942 | Distribución equilibrada | Diseñar mezcla equilibrada de train con soporte por intención; no alterar holdout. |
| AP943 | Distribución por frecuencia | Justificar estimaciones de frecuencia sin datos privados; documentar composición. |
| AP944 | Comparación controlada | Mantener tamaño comparable y evaluación común; no inflar los 5000 ejemplos con duplicados. |
| AP945 | Revisión individual | Verificar revisión documentada del propietario para cada etiqueta del corpus en todos los splits. |
| AP946 | Revisión incompleta | Bloquear corpus si falta alguna revisión; automatización no sustituye revisión humana. |
| AP947 | Discrepancias | Conservar decisiones y adjudicación; bloquear ejemplo no resuelto. |
| AP948 | Cambios al corpus | Revisar nuevamente ejemplos modificados y ampliaciones; registrar versión y hash. |
| AP949 | Retención tres releases | Conservar las tres últimas versiones aprobadas completas por orden trazable. |
| AP950 | Activo antiguo | Proteger modelo activo fuera de las tres últimas y todas sus referencias. |
| AP951 | Rollback antiguo | Proteger versiones requeridas por rollback aunque no estén en las últimas tres. |
| AP952 | Limpieza S3 | Verificar referencias y versiones no actuales, costo y aprobación; no eliminar automáticamente. |
| AP953 | Integridad release | Verificar conjuntamente pesos/tokenizer/config/labels y manifiesto de origen confiable. |
| AP954 | Medición coexistencia | Medir RSS pico, RAM, CPU y OOM de ambos releases junto con servicios base ARM64. |
| AP955 | RAM insuficiente | No activar; conservar versión anterior y proponer alternativa autorizada. |
| AP956 | Invariante worker | Mantener una operación activa global NLU/STT incluso durante calentamiento y cambio. |
| AP957 | Conmutación consistente | No mezclar artefactos ni devolver resultado obsoleto; revalidar propuestas y permisos. |
| AP958 | Fallo de activación | Probar rollback manual verificado sin sacrificar agenda manual; bloquear si no hay evidencia. |
| AP959 | Evaluación quincenal | Documentar evaluación cada 15 días con corpus autorizado, versión y resultados trazables. |
| AP960 | Privacidad evaluación | No emplear conversaciones privadas ni ejecutar mutaciones reales; entorno aislado. |
| AP961 | Degradación calidad | Reportar error crítico, bloquear promoción y proponer respuesta autorizada. |
| AP962 | Sin automatización de entrenamiento | Evaluación no dispara reentrenamiento, publicación ni activación; exigir aprobación independiente. |

## AP963–AP986 — v1.45 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP963 | Piloto de calidad | Evaluar ejemplos, casos críticos y desequilibrio; registrar protocolo y revisión del propietario. |
| AP964 | Procedencia | Conservar la revisión original del propietario y la versión revisada, sin exigir acuerdo. |
| AP965 | Selección de métricas | No fijar métricas ni umbrales definitivos sin evidencia y aprobación. |
| AP966 | Resolución documentada | Conservar correcciones y decisión del propietario; sin ratificación de otros revisores. |
| AP967 | Pendientes | Bloquear etiquetas pendientes hasta resolución del propietario; no imponer etiqueta. |
| AP968 | Revisión completa | Verificar revisión del propietario del 100% de etiquetas utilizadas; validación automática no la sustituye. |
| AP969 | Catálogo pendiente | No aprobar automáticamente listas candidatas ni ampliar funciones/entrenar catálogo definitivo. |
| AP970 | Campo ambiguo | Pedir aclaración específica sin perder datos no afectados; no ejecutar. |
| AP971 | Referencias homónimas | Presentar solo alternativas autorizadas con información mínima. |
| AP972 | Sin opciones autorizadas | Pedir información adicional sin revelar existencia de datos privados o ajenos. |
| AP973 | Revocación durante aclaración | Revalidar permisos al responder; no aplicar referencia previamente autorizada. |
| AP974 | Cambio de propuesta | Invalidar propuesta anterior y solicitar confirmación individual nueva. |
| AP975 | Ambigüedad múltiple | Separar hasta cinco instrucciones; no confirmar en bloque ni omitir OTP de aprobación. |
| AP976 | Contexto antes de vencer | Permitir continuación válida antes de 30 minutos con revalidación de permisos. |
| AP977 | Contexto vencido | A los 30 minutos desde última interacción válida, bloquear reutilización y pedir nuevo contexto. |
| AP978 | Polling no renueva | Polling, actividad ajena y reintentos automáticos no extienden contexto. |
| AP979 | Aislamiento del contexto | No reutilizar contexto de otra cuenta, sesión o ámbito no autorizado. |
| AP980 | TTL independientes | Contexto de 30 min no extiende propuesta de 5 min, OTP de 3 min ni sesión. |
| AP981 | Historial no rehidrata | No reconstruir contexto expirado desde historial ni conversación eliminada. |
| AP982 | RAM mínima | Medir reserva mínima 20% disponible durante coexistencia y sustitución bajo carga completa. |
| AP983 | RAM insuficiente inicial | No iniciar conmutación si no hay evidencia de margen mínimo. |
| AP984 | Caída de margen | Contener candidato y mantener activo/agenda manual si reserva cae por debajo de 20%. |
| AP985 | RAM no equivale a éxito | No aceptar swap como RAM ni margen como única prueba; medir picos, OOM y latencia. |
| AP986 | Conmutación y rollback | Mantener una operación activa global, rollback protegido y activación manual; bloquear si no cumple presupuesto o seguridad. |

## AP987–AP1010 — v1.46 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP987 | Ventana de contexto | Comparar tamaños sin fijar máximo arbitrario, registrar memoria calidad y casos de uso. |
| AP988 | Límite de contexto | Probar referencias largas, correcciones y pérdida de información; pedir aclaración si falta contexto. |
| AP989 | TTL independiente | A los 30 minutos invalidar contexto, no extender propuestas ni sesiones por continuidad. |
| AP990 | Redis frente a memoria | Comparar ambas opciones bajo misma carga, sin seleccionar por inferencia. |
| AP991 | Vencimiento y limpieza | Probar TTL y eliminación de contexto sin renovar por polling ni reintentos. |
| AP992 | Revocación y borrado | Impedir acceso a contexto revocado o eliminado en ambas alternativas. |
| AP993 | Fallo y reinicio | No rehidratar contexto perdido desde historial ni reejecutar comandos interrumpidos. |
| AP994 | Aislamiento | No cruzar contexto entre actores, sesiones, diálogos o propietarios. |
| AP995 | Conversaciones simultáneas | No inventar cuota definitiva; preservar límites independientes de cola. |
| AP996 | Transcripción clara | Permitir flujo normal sin revisión obligatoria, con confirmación de mutaciones. |
| AP997 | Transcripción incierta | Solicitar revisión concreta del fragmento y bloquear acción dependiente. |
| AP998 | Entidades críticas | Probar incertidumbre en fechas, nombres, expedientes, cifras y negaciones. |
| AP999 | Alternativas autorizadas | No mostrar referencias ajenas o privadas al resolver ambigüedad. |
| AP1000 | Edición posterior | Invalidar propuesta previa y reinterpretar corrección con autorización vigente. |
| AP1001 | Liberación de audio | Eliminar audio inmediatamente incluso cuando haga falta revisión. |
| AP1002 | Revisión no ocupa worker | Liberar plaza tras procesamiento; nueva inferencia requiere admisión. |
| AP1003 | Piloto de 500 | Protocolo verifica exactamente 500 ejemplos representativos seleccionados con trazabilidad. |
| AP1004 | Revisión del piloto | Registrar la revisión del propietario de cada etiqueta del piloto; no exigir acuerdo. |
| AP1005 | Corrección del piloto | Bloquear etiquetas no aprobadas y registrar decisiones del propietario. |
| AP1006 | Separación del corpus | No usar ejemplos/grupos empleados para ajuste como prueba final independiente. |
| AP1007 | Comparación de herramientas | Medir esfuerzo, errores y offsets sin exigir acuerdo entre revisores. |
| AP1008 | Alternativas activación | Si sustitución no viable, comparar opciones sin seleccionar ni ejecutar sin autorización. |
| AP1009 | Seguridad en fallback | Mantener RAM mínima, presupuesto, agenda manual, única operación y rollback protegido. |
| AP1010 | Bloqueo sin opción aprobada | Mantener modelo actual; no mantenimiento, despliegue ni ampliación automática. |

## AP1011–AP1034 — v1.47 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP1011 | Piper candidato | No seleccionar ni instalar motor o voz antes de auditoría y benchmark. |
| AP1012 | Licencias TTS | Verificar licencia y procedencia separadas de motor y cada voz. |
| AP1013 | Español TTS | Evaluar frases ficticias es-MX, nombres, horarios y negación. |
| AP1014 | Capacidad TTS | Medir RAM CPU latencia coste y coexistencia con servicios; preservar límites NLU/STT. |
| AP1015 | Velocidad inicial | Usar 1× por defecto; aceptar solo rango y pasos aprobados v1.48. |
| AP1016 | Velocidad por usuario | No cruzar preferencias entre cuentas; validar configuración y accesibilidad. |
| AP1017 | Pausa y reanudación | Pausar y reanudar respuesta vigente solamente después de validar autorización. |
| AP1018 | Detener | Detener respuesta sin reproducción automática ni activar micrófono. |
| AP1019 | Revocación TTS | Bloquear reanudación de contenido revocado o sesión inválida. |
| AP1020 | Fallo TTS | Conservar respuesta textual y estado real de operación, sin nueva mutación. |
| AP1021 | Agrupación historial | Agrupar conversaciones propias independientes sin mezclar propietarios. |
| AP1022 | Historial vencido | Excluir expirados y no prolongar plazo al abrir o valorar. |
| AP1023 | Historial y contexto | No rehidratar historial como contexto expirado ni revalidar propuesta por abrir. |
| AP1024 | Borrado historial | Eliminar anticipadamente según alcance, impedir reaparición tras restore. |
| AP1025 | Cuota diálogos | No fijar cantidad de conversaciones activas por inferencia. |
| AP1026 | Valoración positiva negativa | Permitir ambas opciones voluntarias sin requerir motivo. |
| AP1027 | Motivo opcional | No precargar ni enviar texto privado automáticamente. |
| AP1028 | Payload feedback | No adjuntar audio, conversación, transcripción, secretos ni datos de cita. |
| AP1029 | Autorización feedback | Rechazar valoración de respuesta ajena y no exponer referencias privadas. |
| AP1030 | Feedback separado | No incorporar feedback real al dataset ni activar reentrenamiento. |
| AP1031 | Comparativa entorno | Comparar local y servicios gratuitos con protocolo reproducible común. |
| AP1032 | Transferencia privada | Bloquear transferencia de datos y artefactos derivados privados incluso a servicio gratuito. |
| AP1033 | Auditoría de servicio | Verificar cuotas, términos, retención, licencias y coste antes de proponer. |
| AP1034 | Autorización entrenamiento | No crear cuenta, transferir, entrenar o contratar sin aprobación; selección final pendiente. |

## AP1035–AP1058 — v1.48 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP1035 | TTS local candidato | Evaluar Piper por web, Android e iOS sin asumir compatibilidad. |
| AP1036 | Licencias de voz | Auditar motor y voces por separado y verificar integridad antes de descarga autorizada. |
| AP1037 | Dispositivo incompatible | Conservar texto sin enviar información a terceros ni activar fallback no aprobado. |
| AP1038 | Separación STT/NLU | No trasladar reconocimiento o inferencia NLU al dispositivo por evaluar TTS local. |
| AP1039 | Privacidad síntesis | Solo contenido autorizado, sin secretos ni persistencia privada web. |
| AP1040 | Velocidad predeterminada | 1× al iniciar sin preferencia aprobada. |
| AP1041 | Valores velocidad | Aceptar exactamente 0.5×, 0.75×, 1×, 1.25×, 1.5×, 1.75× y 2×. |
| AP1042 | Velocidad inválida | Rechazar multiplicadores fuera de lista sin redondear silenciosamente. |
| AP1043 | Velocidad y accesibilidad | Evaluar comprensión, controles accesibles y extremos en cada plataforma. |
| AP1044 | Velocidad y sesión | Aislar preferencias entre cuentas y no extender plazos de seguridad. |
| AP1045 | Título determinista | La misma intención y mismas reglas aprobadas producen el mismo título genérico. |
| AP1046 | Título privado | No extraer nombres, expedientes, direcciones u otros datos sensibles para título automático. |
| AP1047 | Edición título | Autorizar edición al titular y proteger la edición de regeneración automática. |
| AP1048 | Título ambiguo | No inventar intención ni señalar ejecución; regla genérica por aprobar. |
| AP1049 | Título ajeno | Rechazar lecturas y modificaciones de agrupaciones no autorizadas. |
| AP1050 | Título y vigencia | Editar título no renueva historia, contexto ni propuesta. |
| AP1051 | Retención feedback | Vencimiento de 30 días, sin renovación por lectura o uso. |
| AP1052 | Restauración feedback | No mostrar registros vencidos tras restauración de respaldo. |
| AP1053 | Acceso individual candidato | Comparar mínimo privilegio y auditoría sin habilitar acceso prematuro. |
| AP1054 | Acceso agregado candidato | Evaluar utilidad y riesgo de reidentificación sin contenido individual. |
| AP1055 | Feedback voluntario | No adjuntar conversaciones ni transferir datos al entrenamiento de forma automática. |
| AP1056 | Investigación proveedores | Verificar cuotas, términos, licencias, privacidad y coste vigentes antes de seleccionar. |
| AP1057 | Comparativa local gratuito | Usar metodología experimental común y documentar resultados sin inventarlos. |
| AP1058 | Transferencia y entrenamiento | Permitir experimentos locales sintéticos sin etiquetas pendientes; no transferir datos privados ni crear cuentas sin autorización. |

## AP1059–AP1082 — v1.49 (diseñadas, NO EJECUTADAS)
| ID | Escenario | Resultado esperado |
|---|---|---|
| AP1059 | Dirección visual | Profesional minimalista e índigo moderno; no replicar marca o interfaz de Google Calendar. |
| AP1060 | Auditoría componentes web | Evaluar Tailwind CSS y componentes shadcn/ui con versiones, licencias y accesibilidad; no instalar sin autorización. |
| AP1061 | Auditoría móvil | Evaluar NativeWind y componentes propios en Expo; no fijar SDK o SO mínimo por inferencia. |
| AP1062 | Auditoría router | React Router candidato aprobado sujeto a auditoría; no sustituir sin autorización. |
| AP1063 | Separación componentes | Compartir contratos/tokens sin trasladar autorización ni componentes web innecesarios a móvil. |
| AP1064 | Tokens de tema | Contraste y estados verificados en claro/oscuro; no certificar valores de referencia sin pruebas. |
| AP1065 | Categorías y estados | Distinguir color personalizado y estados semánticos con etiquetas e iconos. |
| AP1066 | Layout amplio | Navegación y calendario mantienen acciones autorizadas visibles y foco accesible. |
| AP1067 | Layout estrecho | Controles accesibles y sin hover; evitar desplazamiento horizontal innecesario. |
| AP1068 | Adaptación en vivo | Cambiar ancho/orientación/zoom sin perder borradores autorizados ni foco. |
| AP1069 | Ruta directa web | Recargar ruta legítima mediante SPA fallback sin convertir errores API en HTML. |
| AP1070 | Ruta ajena | No revelar registros privados ni permitir acceso mediante guard o parámetros manipulados. |
| AP1071 | Cambio de propietario | Limpiar estado, consultas y navegación privados del contexto anterior. |
| AP1072 | Calendario accesible | Navegar fechas con teclado y lector; ofrecer alternativa sin arrastrar. |
| AP1073 | Calendario inicial | Mensual, lunes inicio, AM/PM y zona/idioma según decisiones previas. |
| AP1074 | Formulario cita | Mostrar campos por modalidad/tiempo sin inventar datos ni omitir confirmaciones. |
| AP1075 | Solicitud de modificación | Separar propuesta, aprobación y cambio efectivo; mostrar diferencias y seguridad aplicable. |
| AP1076 | Avisos privados | No revelar información revocada en notificación, detalle o ruta. |
| AP1077 | Estados de error | Distinguir carga, vacío, fallo, denegación y expiración sin filtrar existencia ajena. |
| AP1078 | Offline móvil | Mostrar ventana, pendientes y conflictos; no simular éxito servidor ni persistir web. |
| AP1079 | Accesibilidad web | axe-core/Playwright y revisión manual WCAG 2.2 AA, ambos idiomas/temas. |
| AP1080 | Accesibilidad móvil | Maestro y pruebas físicas TalkBack/VoiceOver, texto dinámico, foco y controles. |
| AP1081 | Asistente accesible | Controles de voz/texto, aclaración, confirmación y TTS sin depender exclusivamente de audio. |
| AP1082 | Cierre de UI | Documentar prototipo, decisiones pendientes y evidencia; no declarar auditoría o conformidad sin ejecución. |

## v1.50 — aceptación de dominio y API (NO EJECUTADA)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP1083 | Agenda única concurrente | Dos altas simultáneas de agenda propia producen una única agenda autorizada. |
| AP1084 | Alta duplicada | No se permite segunda agenda por propietario vía API ni bypass directo. |
| AP1085 | Categorías aisladas | Agenda propia conserva categorías/privacidad propias sin cruzar otros owners. |
| AP1086 | Asistente agenda personal | Misma cuenta asistente tiene agenda propia; puede actuar como dueño solo en ella. |
| AP1087 | Cambio de contexto | Agenda propia y dos vínculos laborales no mezclan consultas, caché ni autoridad. |
| AP1088 | IDOR agenda personal | Otro propietario o asistente sin vínculo no accede a recursos personales. |
| AP1089 | Reasignación autorizable | Asistente solicita reasignar a colaborador vigente mismo dueño; evento sigue intacto. |
| AP1090 | Reasignación ajena | Destino de otro dueño o revocado se rechaza sin revelar datos. |
| AP1091 | Revocación entre solicitud y aprobación | Revalidación de destino y solicitante impide aplicar reasignación obsoleta. |
| AP1092 | Cierre sin responsables | Propietario marca realizada manualmente una cita sin asignados. |
| AP1093 | Conjunto vacío | Retirar último responsable no finaliza automáticamente ni autoasigna propietario. |
| AP1094 | Cierre no autorizado | Asistente no puede cerrar directamente cita ajena sin responsables; no confundir con completar su asignación. |
| AP1095 | Corrección histórica | Propietario corrige cita pasada individual con historial, sin reactivar recordatorios. |
| AP1096 | Realizada histórica | Corrección individual conserva evidencia de realización sin reapertura automática. |
| AP1097 | Serie histórica | Edición de serie no modifica ocurrencias pasadas/realizadas; rechazo de corrección directa por asistente. |
| AP1098 | Restauración sin reactivación | Restaurar información no reactiva asignaciones, acuses ni avisos previos. |
| AP1099 | Carrera restauración/purga | Serializar; no restaurar objeto ya purgado ni autorizar fuera de ventana. |
| AP1100 | Referencias históricas | Conservar categoría retirada no seleccionable; no reactivar solicitudes antiguas. |
| AP1101 | Deadline solicitud | Antes de 7 días puede resolverse si cumple todos los gates; al alcanzar vencimiento no aplica. |
| AP1102 | Job expiración caído | La aprobación rechaza vencida aun sin cambio materializado de estado por job. |
| AP1103 | No renovar deadline | Leer, reintentar o preparar offline no reinicia plazo desde creación servidor. |
| AP1104 | Retirar propia | Solicitante vigente retira pendiente, queda historial, cita y acuses intactos. |
| AP1105 | Retirada ajena | Otro usuario no retira solicitud; terminal no se retira. |
| AP1106 | Race retirada/aprobación | Solo una transición gana; retirada ganadora bloquea mutación, aprobación ganadora no se revierte. |
| AP1107 | Privatización historial | Propietario conserva historial; asistente pierde acceso directo e indirecto. |
| AP1108 | Recompartir | No restituye automáticamente comentarios, revisiones o asignaciones previamente restringidas. |
| AP1109 | ETag histórico | Acceso histórico bloqueado aun con IDs y ETag antiguos; no filtra contadores. |
| AP1110 | Extremos | Evento finaliza al inicio de otro: intervalos no se solapan; no inventar fin. |
| AP1111 | Fecha final inclusiva | Serie genera ocurrencia válida en fecha final; ninguna posterior. |
| AP1112 | Conteo generado | Cantidad se basa en ocurrencias generadas, no número de periodos iterados; excepciones no aprobadas se bloquean. |
| AP1113 | DST repetido | Pedir selección de offset válido; no elegir automáticamente. |
| AP1114 | DST inexistente | Solicitar nueva hora válida; no desplazar silenciosamente. |
| AP1115 | DST serie | No aplicar cambio ambiguo hasta resolver explícitamente; conservar pasadas/realizadas. |
| AP1116 | Día completo default | Nueva cita ALL_DAY sin elección queda ocupada. |
| AP1117 | Disponibilidad editable | Propietario puede elegir disponible según contrato; no bloquea rango. |
| AP1118 | Privada ocupada | Solo bloque ocupado sin revelar datos de cita privada ajena. |
| AP1119 | Avisos retirados | Retirar responsable cancela avisos pendientes y revalida en entrega. |
| AP1120 | Nuevo responsable | No programar aviso para nuevo responsable hasta confirmación autorizada. |
| AP1121 | Avisos concurrentes | Race revocación/confirmación no envía a no autorizado ni duplica avisos; preservar otros destinatarios. |
| AP1122 | Offline solapamiento | Cita autorizada que inicia antes del rango y termina dentro se incluye. |
| AP1123 | Offline extremos y zona | Consulta por zona efectiva y extremos inclusivo/exclusivo; no inventar hora de fecha civil. |
| AP1124 | Offline privacidad | No incluir privada ajena aun si solapa; citas totalmente fuera se excluyen. |
| AP1125 | Borrador conflicto | Conserva borrador autorizado cifrado, no muta servidor hasta resolución manual. |
| AP1126 | Pérdida permiso | Al detectar revocación purgar borrador antes de lectura/sync; no prometer revocación instantánea offline. |
| AP1127 | Vencimiento y resolución | Expiración 7 días purga incluso conflictivo; antes de vencimiento resolución revalida versión y permisos. |

## v1.51 — aceptación seguridad y privacidad (NO EJECUTADA)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP1128 | Recuperación sin pruebas | Sin correo ni códigos, denegar sesión hasta comprobación manual según protocolo aprobado. |
| AP1129 | Ingeniería social | Operador no usa expedientes o datos de agenda como evidencia suficiente ni los revela. |
| AP1130 | Recuperación auditada | Solo operador autorizado y evidencia mínima; protocolo no aprobado bloquea flujo excepcional. |
| AP1131 | Emisión inicial | Tras completar registro seguro, emitir exactamente diez códigos de un solo uso sin exponerlos en logs. |
| AP1132 | Regeneración | Reautenticación válida invalida todos los códigos anteriores y crea diez nuevos. |
| AP1133 | Carrera de códigos | Consumo/regeneración concurrentes no dejan código anterior válido ni consumo duplicado. |
| AP1134 | Cambio correo completo | Contraseña, código previo y verificación nueva válidos; cambio y revocación de todas las sesiones. |
| AP1135 | Cambio incompleto | Sin cualquiera de los tres requisitos no modificar correo ni habilitar acceso alternativo. |
| AP1136 | Cambio concurrente | Unicidad, desafío ligado a destino y revocación impiden refresh anterior o cambio a destino distinto. |
| AP1137 | Verificación 24 h | Desafío válido antes de 24 h solo si demás requisitos satisfechos. |
| AP1138 | Frontera registro | A las 24 h exactas o después, denegar aunque job de expiración no corra. |
| AP1139 | Propósito registro | No aceptar token registro como invitación, LOGIN ni APPROVAL; sus plazos no cambian. |
| AP1140 | Reautenticación crítica | Cambiar contraseña/correo, regenerar códigos y solicitar eliminación sin reautenticación se rechazan. |
| AP1141 | Propósito reautenticación | Comprobante de aprobación no autoriza otro acto crítico; no reutilizar un propósito distinto. |
| AP1142 | Carrera sesión | Revocación o cambio de actor antes de commit bloquean acción sensible. |
| AP1143 | Correo obligatorio MVP | No omitir segundo paso por cliente, refresh, NLU o soporte. |
| AP1144 | Riesgo residual | Sin revisión y aceptación de riesgo residual bloquear habilitación productiva afectada. |
| AP1145 | Autenticadores futuros | TOTP/passkeys no se declaran instalados ni requisito adoptado; no afirmar AAL2 NIST. |
| AP1146 | Admin no propietario | Administrador técnico no obtiene lectura ordinaria de citas/expedientes/conversaciones. |
| AP1147 | Canales indirectos | Logs, backups, métricas y soporte no conceden acceso ordinario al contenido. |
| AP1148 | Operador limitado | Recuperar identidad no otorga permisos sobre agenda ni contenido NLU. |
| AP1149 | Datos reales bloqueados | Sin revisión jurídica, política y controles aprobados no introducir datos jurídicos reales. |
| AP1150 | Datos sintéticos | Fixtures, staging, dataset, capturas y evidencias usan datos ficticios. |
| AP1151 | Minimización | Tras aprobación solo tratar campos necesarios, no afirmar cumplimiento por configuración técnica. |
| AP1152 | Solicitud eliminar cuenta | Titular reautenticado solicita eliminación; no borrar al mero envío sin control. |
| AP1153 | Relaciones ajenas | Eliminación no produce cascada indiscriminada sobre otros propietarios ni pierde conservación justificada. |
| AP1154 | Restauración tras baja | Backup no habilita cuenta ni datos eliminados antes de reconciliar; procedimiento pendiente bloquea ejecución. |
| AP1155 | Retención asociada | Mientras exista cita, incluir comentarios/solicitudes/acuses incluso durante eliminación lógica. |
| AP1156 | Purga relacionada | Al purgar cita, aplicar purga asociada según política; conservación legal justificada se restringe. |
| AP1157 | Retenciones distintas | Caducidad 7 días de solicitud no borra historial; auditoría 365 días separada. |
| AP1158 | Historial por mensaje | Mensaje antiguo vence individualmente aunque conversación tenga mensajes recientes. |
| AP1159 | No renovación historia | Nueva interacción o cambio de título no reinicia plazo de mensaje existente. |
| AP1160 | Historial filtrado | Vencidos no retornan por consulta, búsqueda, caché, paginación ni reconstrucción de contexto. |
| AP1161 | Logout offline confirmado | Advertir pérdida de pendientes; confirmado, bloquear y purgar datos, tokens y claves sin conexión. |
| AP1162 | Logout cancelado | Cancelar confirmación no ejecuta purga; acceso sigue sujeto a autorización vigente. |
| AP1163 | Fallo purga local | Si falla limpieza, denegar acceso; no afirmar revocación remota sin confirmación de servidor. |
| AP1164 | Segundo plano | Al pasar a segundo plano bloquear inmediatamente y ocultar contenido sensible. |
| AP1165 | Regreso app | Exigir desbloqueo seguro; no ampliar sesión ni autorización offline. |
| AP1166 | Prueba física | Transiciones del SO no exponen vista previa ni reproducción confidencial; verificar en Android/iOS. |
| AP1167 | Privacidad vocal default | Cinco tipos de datos inicialmente deshabilitados hasta autorización explícita. |
| AP1168 | Permisos separados | Micrófono concedido no habilita lectura; filtro previo a TTS local y nunca leer secretos. |
| AP1169 | Preferencia indeterminada | Sin configuración válida no habilitar lectura; conservar texto autorizado. |
| AP1170 | Push no concedido | Denegación no bloquea agenda ni avisos internos y no permite enviar push. |
| AP1171 | Consentimiento expreso | Solo registrar/entregar a destinatario autorizado con permiso y preferencia vigente, payload neutro. |
| AP1172 | Retiro consentimiento | Retirada impide nuevos push y revalida trabajos pendientes; avisos internos continúan. |

## v1.52 — aceptación de infraestructura y operación (NO EJECUTADA)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP1173 | Presupuesto inclusivo | Sumar facturación AWS recurrente, pruebas temporales e impuestos; no aprobar si total supera 18 USD. |
| AP1174 | Terceros | Costos externos no se descuentan del total AWS; aprobación independiente antes de contratación. |
| AP1175 | Datos de costo insuficientes | Sin tarifas vigentes/entradas suficientes no declarar viabilidad ni contratar. |
| AP1176 | Alertas no son corte | Alertas 80/90/100% no se interpretan como garantía de techo o apagado automático. |
| AP1177 | Instancia única condicional | No aprobar producción sin pruebas satisfactorias de seguridad y recuperación. |
| AP1178 | Pérdida EC2 | Ensayar pérdida completa en entorno aislado y recuperar agenda manual con permisos reconciliados. |
| AP1179 | Fallo capacidad ARM | Si t4g.small no supera carga/costo no seleccionar SKU ni ampliar automáticamente. |
| AP1180 | Sin alta disponibilidad ficticia | Documentar punto único de fallo sin afirmar SLA ni garantía 24/7. |
| AP1181 | Diez usuarios | Validar capacidad/costo en escenario inicial de hasta diez usuarios con datos sintéticos. |
| AP1182 | Usuario adicional | Antes de superar diez exigir nueva evaluación de capacidad y costo; bloquear alta no aprobada. |
| AP1183 | Carrera de altas | Altas/invitaciones concurrentes no permiten superar escenario validado; mecanismo por diseñar. |
| AP1184 | Cuotas independientes | No confundir usuarios con sesiones o plazas NLU/STT ni revocar acceso existente por cuota arbitraria. |
| AP1185 | Medición RTO | Medir desde incidente hasta agenda manual segura restaurada, incluyendo detección, autorizaciones y verificación. |
| AP1186 | RTO ocho horas | Ensayo de recuperación supera gate temporal únicamente si duración <= 8 h y seguridad comprobada. |
| AP1187 | RTO incumplido | Duración superior a ocho horas bloquea gate productivo y genera remediación documentada. |
| AP1188 | RTO versus RPO | Demostrar ambos por separado; restauración rápida con pérdida excesiva no aprueba. |
| AP1189 | Pérdida protección RPO | Si punto recuperable externo supera una hora o no verificable, bloquear nuevas escrituras de negocio. |
| AP1190 | Lectura segura degradada | Permitir únicamente consultas con autorización vigente y seguridad demostrada; 304 no elude control. |
| AP1191 | Mutación en carrera | Revalidar protección al commit, incluidos aprobación, worker, NLU y sincronización; sin éxito ficticio. |
| AP1192 | Restablecer protección | Reabrir escrituras solo tras verificar cadena, integridad, seguridad y autorización operativa; fallar cerrado si incierto. |
| AP1193 | Aviso vencido | Registrar aviso vencido durante caída sin reenviarlo. |
| AP1194 | Cita pasada o cancelada | No enviar aviso de cita pasada, cancelada o sin autorización actual. |
| AP1195 | Cita futura | Reconciliar y considerar solo cita futura autorizada y aviso vigente según política; no asumir entrega. |
| AP1196 | Deduplicación recuperación | Reinicios y resultados de envío inciertos no provocan reenvío ciego; preservar consentimiento y privacidad. |
| AP1197 | Ventana aprobada | Mantenimiento requiere alcance, autorización previa y aviso a afectados sin datos privados. |
| AP1198 | Sin ventana autorizada | No ejecutar cambios productivos por horario, CI ni aprobación genérica. |
| AP1199 | Rollback preparado | Validar backup, impacto y criterio de aborto; rollback productivo sujeto a autorización aplicable. |
| AP1200 | Comunicaciones | Notificar impacto de ventana y recuperación por canales aprobados sin prometer disponibilidad. |
| AP1201 | Suplente obligatorio | Sin administrador autorizado y suplente designado/procedimiento comprobado bloquear producción. |
| AP1202 | Identidades independientes | Administrador y suplente no comparten credenciales ni obtienen acceso ordinario a contenido privado. |
| AP1203 | Escalamiento | Ensayar transferencia de responsabilidad y alerta sanitizada sin divulgar expedientes. |
| AP1204 | Fallo de detector | Evaluar aviso independiente de EC2/Resend; ausencia de alerta interna no demuestra servicio sano. |
| AP1205 | Contención autorizada | Solo ejecutar contención reversible con procedimiento específico previamente aprobado y auditado. |
| AP1206 | Restauración específica | No restaurar producción a partir de aprobación genérica de contención. |
| AP1207 | Cambios destructivos | Destroy, borrado, cambio irreversible o manipulación destructiva requiere autorización específica. |
| AP1208 | Dominios pendientes | No inventar dominio, subdominios web/API ni remitente; no modificar DNS ni TLS sin autorización. |

## v1.53 — aceptación del proceso de desarrollo (NO EJECUTADA; controles documentales y futuros de ejecución)
| ID | Caso | Resultado esperado |
|---|---|---|
| AP1209 | Repositorio existente | No crear repositorio ni asumir ruta; si no se identifica, bloquear auditoría real. |
| AP1210 | Auditoría de lectura | A01 no instala ni cambia repo o infraestructura; registrar evidencia real. |
| AP1211 | Develop ausente | Detener preparación de feature si develop no existe; no crearla por inferencia. |
| AP1212 | Base verificada | Feature parte de develop limpia con dependencias integradas y SHA registrado. |
| AP1213 | Merge autorizado | Integración feature a develop exige autorización individual del SHA exacto. |
| AP1214 | Promoción por entregable | Develop a main requiere alcance y autorización independiente. |
| AP1215 | Publicación separada | Autorización de merge no implica push, PR, release ni deploy. |
| AP1216 | Commits directos y coherentes | No commits directos en main/develop; commits lógicos, coherentes y verificables sin límite obligatorio de líneas (sustituye límite histórico de 200 líneas). |
| AP1217 | Dependencia incompleta | No READY si falta prerrequisito, evidencia o decisión bloqueante. |
| AP1218 | Revisor designado | El propietario es el único revisor humano; registrar su identidad y evidencia. |
| AP1219 | Revisión individual | Cada etiqueta de piloto o corpus utilizada tiene revisión y decisión documentadas del propietario. |
| AP1220 | Sin bloqueo global por ML | Pendiente revisores no impide agenda manual independiente. |
| AP1221 | Fichas de tarea | Cada ID WBS tiene subtareas, dependencias, skills, pruebas y criterios de aceptación. |
| AP1222 | DAG sin ciclos | Todos los IDs de dependencias existen y no hay ciclos. |
| AP1223 | Trazabilidad | A01 registra AP aplicables; no eliminar IDs o afirmar ejecución por documentación. |
| AP1224 | Gate parcial | Cobertura parcial o escenario crítico no ejecutado no verifica gate global. |
| AP1225 | Contexto selectivo | Cargar skills y rangos pertinentes, no dataset ni historial completo. |
| AP1226 | Checkpoint | Incluir SHA, evidencia y bloqueos; invalidar contexto obsoleto. |
| AP1227 | Consolidación preservada | v2.0 deberá preservar decisiones, preguntas, pruebas y antecedentes; no cerrar pendientes por reducción. |
| AP1228 | Producción no autorizada | Plan maestro no autoriza cambios, gasto, entrenamiento ni infraestructura. |
