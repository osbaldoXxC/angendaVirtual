# Notificaciones internas y push — v1.10

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Canales internos y push confirmados. Expo Push Notifications y recordatorios generales por usuario y personalizados por cita confirmados; alcance web, permisos de notificación, tipos adicionales y valores pendientes; personalizados complementan generales sin duplicados y destinatarios de recordatorios configurables por propietario confirmados. Correo confirmado para identidad (verificación, invitaciones y segundo paso); no aprobado para avisos de agenda.

## Flujo candidato
- Solicitud de modificación: persistir solicitud y aviso interno al propietario original en transacción con outbox. Worker envía push después de commit; la cita no cambia.
- Aprobación/rechazo: actualizar solicitud, auditoría y revisiones; avisar al solicitante como propuesta pendiente de política. Asignación, acuse, cancelación y realización: eventos para definir destinatarios y preferencias.
- Buzón interno es fuente durable; push es señal auxiliar de mejor esfuerzo. Si se rechazan permisos o falla el proveedor, el aviso interno sigue disponible. Recibir o abrir un push no es estar enterado ni aprobar.
- Push con texto neutro, sin cliente, motivo, expediente, dirección, detalle privado ni token de sesión. Deep link opaco: autenticar y reautorizar relación y recurso antes de mostrar; propietario seleccionado por alcance autorizado. Evitar fuga en lockscreen.
- Propuesta: registro de dispositivos ligado a usuario/sesión con revocación/logout, tokens protegidos y nunca en logs. Antes de enviar verificar destinatario y permisos vigentes; reintentos acotados, outbox idempotente, dead letter e inspección. No prometer entrega exactamente una vez del proveedor; deduplicar UI.
- Expo Push seleccionado para móvil; comprobar compatibilidad, privacidad y costo antes de operar. No elegir web push, TTL, frecuencia, valores de recordatorio ni correo de agenda sin ADR. Proveedor de correo transaccional de identidad: Resend confirmado.

Pruebas: solicitud pendiente notifica solo al propietario correcto, fallo push conserva buzón, dispositivo compartido/logout, token inválido, duplicados, enlace de usuario revocado, ausencia de contenido sensible y revalidación de la agenda al abrir el aviso. Ninguna prueba ejecutada todavía.

Nuevo acuse obligatorio tras modificación efectiva: producir señal de revisión y nuevo acuse pendiente para responsables vigentes aplicables, de forma durable; política de destinatarios, plantillas y preferencias aún pendiente. No emitir nueva obligación por comentario o solicitud no aplicada. Push neutro, deep link revalida autorización; entrega y configuración operativa pendientes (Expo Push confirmado).

Privatización: no enviar contenido de la cita a responsables retirados; reautorizar antes de consumir outbox o abrir deep links antiguos. Aviso neutro de revocación: propuesta pendiente de política. Varios responsables reciben/consultan su propio estado de acuse; no propagar como acuse colectivo.

Resend para identidad, invitaciones y segundo paso por correo exclusivamente. Revocación retira acceso y suprime entregas de datos al vínculo revocado; avisos de devolución y finalización, destinatarios y plantillas pendientes. Expo Push confirmado; configuración y alcance web pendientes.

## Actualización v1.7
Expo Push y recordatorios generales/personalizados: ver EXPO-PUSH-Y-RECORDATORIOS.md. Revalidar permisos/revisión en entrega y lectura, no incluir datos sensibles. Cancelación de solicitudes de revocados no genera acceso nuevo.

## Actualización v1.8
Recordatorios generales y personalizados se complementan sin duplicados. Destinatarios configurados por propietario y revalidados; otros tipos de aviso conservan sus pendientes.
## Aplicación v1.9 — recordatorios y zona horaria
Configuración general y personalizada permite intervalos completamente personalizados; no limitar a lista cerrada. Intervalos de 1 minuto a 365 días inclusive y máximo 20 efectivos por cita y destinatario tras deduplicación. Unidades de interfaz y valores predeterminados pendientes. Mantener unión sin duplicados de instantes efectivos por propietario/cita/revisión/destinatario. Selección inicial: propietario y responsables asignados con acceso vigente; el propietario configura la selección. Revalidar al guardar, encolar y entregar. No reactivar destinatarios revocados ni incluir asistentes no asignados por defecto. Retirar avisos de responsables retirados y confirmar avisos de nuevos responsables; restauración sin reactivación automática confirmados v1.50. Recuperación de avisos vencidos pendiente.
Detectar zona horaria del dispositivo y ofrecer configuración manual. Propuesta técnica: usar identificadores IANA válidos, persistir instantes UTC con metadatos de zona, usar contexto temporal explícito al interpretar NLU y mostrar zona al confirmar. No modificar automáticamente instantes existentes por viaje o cambio de preferencia. Modo automático actualiza visualización al viajar; la configuración manual prevalece y el instante original no cambia. Alcance/persistencia de preferencia, fallback, edición y resolución de DST siguen pendientes.

## Aplicación v1.10
- Recordatorios v1.10: intervalo inclusivo 1 minuto–365 días; máximo 20 efectivos por cita/destinatario tras unión y deduplicación, no por canal. Si se excede el límite, rechazar sin cambios parciales; no seleccionar arbitrariamente cuáles eliminar.

## Aplicación v1.11
Offline no garantiza entrega de avisos ni acceso inmediato. Al abrir, revalidar cuando online. No emitir notificaciones sensibles a través de TTS. Recordatorios sin hora requieren hora individual; detalles de series y zona pendientes.

## Aplicación v1.13
No enviar avisos por cambios pendientes offline hasta confirmación central. Solicitar hora individual de recordatorio sin hora específica. Semántica de serie y día completo pendiente.


## Aplicación v1.14 — decisiones vigentes
- D18: emitir avisos de vencimiento offline a 48 h, 24 h y 1 h antes de las 168 h desde la última validación exitosa del alcance. No extender el plazo ni condicionar la purga a la recepción de avisos. No garantizar entrega cuando el sistema operativo suspende la app; mecanismo de programación, presentación al reabrir y deduplicación quedan por diseñar y probar. Mantener eliminación de datos y cola vencidos, incluso sin sincronizar.
- D18: conflicto manual con tres resultados autorizados: conservar versión del servidor; proponer cambios locales; combinar campos manualmente. Comparar únicamente campos visibles y editables, revalidar sesión, vínculo, versión y autorización antes de aplicar. La combinación manual no es un merge automático. Asistente que modifica cita existente solo genera solicitud al propietario original; nunca se autoaprueba. No reactivar datos revocados ni la cola vencida.

## Actualización v1.18 — decisiones vigentes
Urgente no genera notificaciones adicionales, ni cambia canales, destinatarios o intervalos. Mantener avisos ordinarios ya autorizados por creación, asignación, aprobación, modificación y recordatorios según políticas vigentes.

## Actualización v1.34 — decisiones vigentes
- Idiomas de la aplicación desde primera versión: español e inglés para web y móvil; internacionalizar interfaz, formularios, errores, fechas, calendario, estados, textos accesibles y mensajes del sistema dirigidos al usuario (incluidos avisos y correos según flujo). Códigos de API/estados/IDs estables no traducibles; textos de usuario, nombres, expedientes, categorías y modalidades personalizadas no se traducen automáticamente. Mantener AM/PM, semana inicia lunes y zona horaria según decisiones previas; localizar presentación sin modificar instantes ni autorizaciones. Recursos de traducción completos y pruebas en ambos idiomas; no exponer datos confidenciales en recursos, logs ni proveedores de traducción externos. v1.35 confirma i18next y react-i18next, español de México predeterminado modificable y preferencia independiente por dispositivo. Locale inglés en-US confirmado v1.36; mecanismo seguro de persistencia pendiente. NLU, STT y TTS inicialmente en español; inglés en una fase posterior, sujeto a evaluación y autorización. No prometer interpretación inglesa no validada; explicar limitación claramente en interfaz en inglés y conservar agenda manual.

## Actualización v1.35 — decisiones vigentes
- i18next y react-i18next confirmados para web y móvil. Español de México (es-MX) predeterminado y modificable; inglés disponible desde MVP de la interfaz. Preferencia de idioma independiente por dispositivo: cambiarlo en uno no altera otro ni la configuración de tema o zona horaria. Recursos locales versionados de ambos idiomas, sin traducción automática de contenido privado, IDs o códigos API. Locale inglés en-US confirmado v1.36; namespaces, formato de traducciones, mecanismo de persistencia seguro y gestión de plantillas de correo/push pendientes. No usar LocalStorage/sessionStorage ni persistencia privada web para recordar idioma; evaluar almacenamiento de preferencia no sensible compatible con política aprobada, sin introducir identificadores de sesión. No asumir sincronización de preferencias. Incluir estados de carga, errores, accesibilidad, pluralización, fallback es-MX y pruebas de textos faltantes; AM/PM y lunes permanecen. Validar cambios sin alterar datos, permisos ni instantes; recursos necesarios disponibles offline móvil.
- NLU, STT y TTS inicialmente en español; inglés del asistente inteligente se pospone a versión posterior, no es requisito funcional del MVP. En interfaz inglesa mostrar aviso localizado de que comandos de texto/voz funcionan en español; mantener toda agenda manual bilingüe. No ejecutar mutaciones si el comando no se comprende; no traducir instrucciones automáticamente ni enviar audio/texto a servicios externos. Si se usa el NLU desde interfaz inglesa, distinguir textos del sistema localizables de interpretación/transcripción y respuesta hablada en español. Motor STT/NLU EC2, TTS: evaluar Piper en español (v1.47), selección y ubicación pendientes; no ampliar dataset a inglés, entrenar ni desplegar sin autorización. Plan de expansión, fecha, detección de idioma y tratamiento de comandos mixtos pendientes; conservar confirmaciones, privacidad vocal y permisos.

## Actualización v1.36 — decisiones vigentes
- Interfaz web/móvil: es-MX predeterminado y modificable, inglés de Estados Unidos en-US confirmado; i18next/react-i18next, preferencia por dispositivo. Usar recursos y formatos explícitos, no detección automática que sustituya es-MX ni traducción automática de datos. Mantener lunes, AM/PM y zona horaria; probar ambos locales y conservar instantes y autorizaciones. NLU, STT y TTS inicialmente en español; inglés del asistente es fase posterior. Persistencia segura, resolución de idioma en correo/push y namespaces siguen pendientes.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Restauración: Solo propietario restaura información de cita eliminada antes de purga autorizada (ventana 90 días), sin reactivar automáticamente asignaciones, acuses ni avisos. Preservar histórico y referencias retiradas no seleccionables; no reabrir solicitudes antiguas. Estado exacto restaurado y tratamiento de conflictos quedan pendientes.
- Avisos y responsables: Cancelar avisos de responsables retirados; solicitar confirmación de avisos para nuevos responsables. No encolar ni entregar antes de confirmación del propietario y revalidación. Mantener deduplicación y límites de recordatorios, sin afectar otros destinatarios autorizados.

## Actualización v1.51 — seguridad y privacidad
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Consentimiento push: Solicitar permiso explícito; si denegado, retirado o no concedido, mantener avisos internos sin bloquear uso de agenda. No registrar/enviar push sin permiso vigente; payload neutro, revalidar destinatario y preferencias. Alcance web, momento de solicitud y manejo técnico de tokens/revocación pendientes.

## Actualización v1.52 — infraestructura y operación
v1.52 — decisiones OP01–OP09 vigentes; referencia canónica: `docs/operacion/CONSOLIDACION-INFRAESTRUCTURA-Y-OPERACION.md`. Las referencias históricas incompatibles se interpretan según esta versión. No se han ejecutado pruebas ni contratado recursos.
- **OP06 — Avisos durante caída:** Al recuperar, reconciliar outbox y recordatorios pendientes con versión efectiva, autorización, destinatarios y preferencias. Avisar únicamente sobre citas futuras autorizadas; registrar avisos vencidos sin reenviarlos. No reproducir colas ciegamente ni enviar duplicados. Conservar consentimiento push, privacidad y cancelaciones previas. Definir tratamiento de límite exacto, citas sin hora, aviso vencido de cita aún futura, incertidumbre de entrega y contrato de deduplicación antes de implementar; nunca reenviar un aviso vencido para simular cumplimiento.
- **OP07 — Mantenimiento:** Ventanas manuales previamente autorizadas, notificando usuarios afectados; estimar impacto, horario/zona, alcance, estado de backups y rollback, evidencia y criterio de abortar. No implica cron fijo ni autoriza despliegue automático; CI GitHub Actions solo pruebas sin credenciales productivas. Cambios de datos, infraestructura, DNS y publicación requieren sus respectivas autorizaciones; no enviar avisos con información privada.
