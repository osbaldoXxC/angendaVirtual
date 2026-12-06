# Segundo factor obligatorio y Resend — v1.10

> Consulta v2.0: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: decisiones de producto confirmadas, diseño técnico candidato; no implementación ni contratación.

## Decisiones aprobadas D1/D2/D3 — 2026-12-06

**D1 — Emisiones LOGIN.** Máximo cinco nuevos desafíos por cuenta en 30 min,
20 por IP en 15 min y 60 por IP en una hora. Una cuenta tiene un solo desafío
activo ligado a su intento de autenticación; repetir LOGIN no reemplaza uno
vigente. Desafío de 600 s y máximo cinco intentos incorrectos. Implementar
límites atómicos y persistentes, con respuesta anti-enumeración y protección
contra abuso distribuido, carreras, bloqueo malicioso y evasión al cambiar IP,
reiniciar sesión o alternar endpoints. Tras vencimiento se permite nuevo
desafío sujeto a cuotas acumuladas. El primer reenvío se permite desde emisión
inicial +120 s, inclusive; máximo tres por cuenta en ventana móvil de 30 min.
Cada reenvío invalida el código anterior, conserva los fallos y el vencimiento
original. No reinicia TTL, cooldown ni cupos de cuenta.

**D2 — Referencias de rutas y recuperación.** Como referencias aprobadas de
separación funcional se contemplan `POST /api/v1/auth/login`,
`POST /api/v1/auth/login/verify`, `POST /api/v1/auth/login/resend`,
`GET /api/v1/auth/recovery-codes/status`,
`POST /api/v1/auth/recovery-codes/initialize`,
`POST /api/v1/auth/reauth/start`, `POST /api/v1/auth/reauth/verify` y
`POST /api/v1/auth/recovery-codes/regenerate`. Usar rutas existentes cuando
sean compatibles. Esta enumeración no define ni inventa esquemas de solicitud,
respuesta o errores; quedan por concretar respetando arquitectura y contratos
previos. No emitir sesión completa antes de LOGIN; conservar vigencias de
access/refresh, el 204 vacío de verificación de registro y protecciones CSRF,
no-cache, respuestas genéricas y antiabuso. No enviar códigos de recuperación
por correo ni exponerlos en logs, telemetría o URLs.

Tras el primer LOGIN exitoso, la interfaz puede ofrecer la sección de seguridad;
la emisión inicial requiere una acción explícita y autenticada. La operación
protegida devuelve los diez códigos solo una vez para mostrarlos, copiarlos o
descargarlos de forma segura. Persistir únicamente verificadores criptográficos;
cada código es de un solo uso y la emisión es atómica. Esta precisión supersede
la formulación anterior de mera presentación tras LOGIN: no es automática.

**D3 — Reautenticación para regenerar códigos.** Exigir sesión vigente,
contraseña actual y verificación reciente por correo según el mecanismo
aprobado. Emitir comprobante opaco, aleatorio y criptográficamente seguro, de
cinco minutos, una sola operación y vinculado a usuario, sesión y acción.
Invalidarlo al usarlo o al cerrar/revocar la sesión; no registrarlo. Aplicar
límites de intentos y reenvíos. Crear atómicamente el nuevo conjunto de diez
códigos y retirar el anterior solo cuando la nueva emisión se complete
correctamente. La verificación por correo no se describe como MFA conforme a
NIST.

Umbrales adicionales operativos de admisión, frontera HTTP y esquemas de las
rutas quedan por concretar. Estas decisiones no son evidencia de implementación
ni habilitan producción. Las reglas históricas incompatibles v1.9/v1.10 sobre
TTL renovado por reenvío y v1.51 sobre entrega de códigos al completar registro
quedan supersedidas en esos puntos. Ver
`CODIGO-CORREO-Y-RECUPERACION.md` y
`SESIONES-Y-REAUTENTICACION.md`.

## Identidad
Registro del propietario y alta por invitación requieren correo verificado. Todo propietario y asistente tiene segundo paso obligatorio; el correo no se describe como MFA conforme a NIST. No emitir access/refresh plenamente habilitados hasta completar LOGIN. Aplicar gate central también en API, refresh, WebSocket si se adopta, NLU y enlaces. Sesión parcial de propósito limitado, expirable y no reutilizable; detalles de TTL pendientes. Fallo del factor nunca concede acceso. Aplicar rate limit, anti-replay, auditoría sin secretos, control de sesión y recuperación segura. D1 fija los límites de emisión LOGIN, cuotas de reenvío y cinco fallos por desafío; D2/D3 fija rutas de referencia y reautenticación para regeneración. Permanecen pendientes la frontera HTTP, esquemas de rutas, operación de admisión y otras verificaciones no aprobadas. No ofrecer bypass por caída del servicio, soporte o simple verificación de correo.

## Invitación
Token aleatorio opaco, hash en backend, vinculado a propietario y destinatario verificado, de uso único. expires_at = issued_at + 48 h; a partir del vencimiento el backend rechaza aceptación. Reloj servidor UTC. Consumo y creación del vínculo atómicos; reenvíos, nueva emisión y cancelación de anteriores pendientes de política; no extender por mera entrega tardía. Aceptación por actor verificado y autenticado con 2FA. Ningún token en localStorage, historial de comandos, logs o telemetría.

## Resend
Proveedor confirmado solo para identidad/invitaciones. Adaptador de correo en backend, clave de envío de alcance mínimo fuera del código y frontend, almacenada en mecanismo seguro de configuración. Usar dominio remitente verificado, DNS y plantillas sin datos de citas; configurar SPF/DKIM/DMARC según dominio y revisión operativa. Diseño candidato: outbox persistente, clave de idempotencia por envío y deduplicación propia; el soporte de idempotencia de Resend no sustituye el control persistente. Reintentos acotados para fallos temporales, no reintentar indefinidamente; no registrar tokens ni cuerpos sensibles. Si se utilizan webhooks, verificar firma y deduplicar antes de actualizar estado. Los enlaces deben ser HTTPS, evitar fuga por referrer/logs y tracking de clics del enlace de autenticación. Si un worker necesita el token para entregar el mensaje, usar secreto temporal cifrado con acceso mínimo y eliminación tras envío/expiración; nunca guardar texto plano durable. Entrega de email no acredita identidad ni concede acceso.

Fuentes técnicas: https://resend.com/features/email-api ; https://resend.com/blog/engineering-idempotency-keys ; https://github.com/resend/resend-openapi . Dominio, plan, costos, TTL de verificación, procedimiento detallado de recuperación excepcional, tratamiento de entrada y controles operativos de admisión/frontera HTTP permanecen pendientes. Longitud y política D1 de LOGIN confirmadas; no provisionar ni enviar correos reales sin aprobación.

## Actualización v1.7
Aplicar el contrato candidato detallado en CODIGO-CORREO-Y-RECUPERACION.md. Resend cubre código de acceso e identidad; 48 h solo para invitaciones. No afirmar NIST OOB.

## Actualización v1.8 (histórica; límites de emisión supersedidos por D1)
La política v1.8 confirmó 10 minutos, cinco fallos por desafío y diez códigos de recuperación. Los límites de nuevas emisiones quedaron definidos después por D1, descrita al inicio. Consultar `CODIGO-CORREO-Y-RECUPERACION.md` para riesgo residual y recuperación.
## Aplicación v1.9 — acceso y reenvíos (histórica; ver límites D1 y TTL D2 vigentes arriba)
Código de 8 caracteres alfanuméricos generado con CSPRNG. Generar con mayúsculas y números, excluir O, 0, I y 1; no asumir exclusiones adicionales ni política de normalización de texto pegado. Nunca exponer el código fuera del correo autorizado ni en logs. Mantener 600 s y cinco fallos por desafío, consumo atómico y 10 códigos de recuperación.
Controlar reenvío LOGIN por cuenta, no por pestaña, IP o identificador de desafío solamente. Espera mínima de 120 s entre reenvíos y máximo 3 en cualquier ventana de 1800 s; usar reloj del servidor y operación atómica durable que reserva el envío antes de encolarlo, con idempotencia de reintentos. La decisión posterior confirma el primer reenvío desde la emisión inicial +120 s, inclusive; esto no altera cooldown/cupo por cuenta, caducidad ni fallos. Rechazar solicitudes que excedan cuotas sin encolar otro correo; respuesta neutra anti-enumeración. Frontera HTTP pendiente. No reiniciar cuotas al cambiar desafío/dispositivo. No usar el reenvío para evadir el quinto fallo; invalidar el código anterior, conservar el vencimiento original y el contador acumulado. Límites adicionales de emisión/admisión y recuperación concreta siguen pendientes. No confundir con verificación de correo o invitación.

## Aplicación v1.10 (histórica; reglas de TTL y primer reenvío supersedidas)
- LOGIN v1.10: 8 caracteres A–Z/0–9, excluir O, 0, I, 1; reenvío rota código y conserva vencimiento original, fallos acumulados y cuotas de 120 s y 3/30 min por cuenta. La regla histórica «vence en 10 minutos» queda supersedida por D2. El primer reenvío desde emisión inicial +120 s inclusive queda confirmado por decisión posterior; no cambia cooldown/cupo por cuenta, caducidad ni fallos. No reactivar desafío agotado ni aceptar código anterior; rotación, verificación y contador deben serializarse. No confundir con registro/invitaciones.


## Actualización v1.23 — decisiones vigentes
Máximo 5 sesiones activas por cuenta; consultar sesiones/dispositivos propios con última actividad y cerrar remotamente. Cupo y revocación en servidor, validación sid antes de servir caché/propuestas/sync. Para una sexta sesión se exige elegir una anterior propia para cerrar; detalles restantes P47. Toda aprobación UI/NLU requiere código por correo del propietario original, ligado al acto y sesión, además de confirmación explícita; no aceptar códigos LOGIN, ni dictarlos al NLU, ni guardarlos en historial. Propuesta NLU 5 min no se extiende por desafío; APPROVAL 3 min, 8 mayúsculas/números sin O0I1, 5 errores; reenvíos APPROVAL 60 s y 2/15 min por cuenta sin reiniciar intentos; otros límites P46 pendientes. Historial privado 30 días con borrado anticipado individual/total, sin logs ni entrenamiento; privacidad vocal configurable por usuario, detalles P48. Ver SESIONES-Y-REAUTENTICACION.md (docs/backend).

## Actualización v1.24 — decisiones vigentes
- Access Token: 15 minutos desde emisión, validación de firma/claims y sesión vigente. Refresh Token: vida absoluta de 30 días desde emisión inicial de la familia, rotación obligatoria en cada renovación sin extender el vencimiento absoluto; revocación de familia y detección de reutilización. No emitir access con vigencia que sobrepase la autorización de sesión. Mantener cookies HttpOnly/Secure en web, access en RAM y refresh SecureStore en móvil. No confundir con permiso offline de 7 días.
- Sexta sesión: después de completar autenticación obligatoria, mostrar solo sesiones propias elegibles mediante contexto de alta restringido (no sesión de agenda). Exigir selección explícita de una anterior propia; revalidar y revocar su familia y crear la nueva sesión atómicamente bajo control de concurrencia por cuenta. En cancelación o fallo no sustituir sesión; nunca seis activas. Detalles de contexto restringido, expiración y metadatos P47 pendientes.
- APPROVAL: código independiente de LOGIN, 8 caracteres de mayúsculas/números sin O, 0, I, 1, máximo 5 intentos incorrectos por desafío y vigencia de 3 minutos desde emisión. Vincular a propietario original, sesión, acto, solicitud y revisión; si NLU, también propuesta vigente de 5 minutos. No reutilizar ni dictar códigos; no aprobar si cualquiera de los plazos vence. APPROVAL: 60 s entre reenvíos, máximo 2 reenvíos por cuenta en ventana móvil de 15 min, sin reiniciar intentos; vigencia del comprobante y límites adicionales P46 pendientes.

## Actualización v1.25 — decisiones vigentes
- Contraseñas: mínimo 12 caracteres, admitir frases (incluidos espacios), bloquear contraseñas comprometidas al registrar, cambiar o recuperar. No recortar ni truncar silenciosamente; no enviar contraseña en claro a terceros ni registrarla. Método de detección, longitud máxima compatible con frases, normalización Unicode y parámetros de hash pendientes; no inventar requisitos adicionales.
- Cambio o recuperación de contraseña: revocar TODAS las sesiones y familias refresh de la cuenta, incluida la actual; invalidar contextos de alta, desafíos/comprobantes y propuestas asociados a sesiones revocadas. Aplicar en transacción o mecanismo atómico equivalente con actualización de credencial; exigir LOGIN completo con código de correo. No modificar vínculos de otros propietarios ni sesiones de otras cuentas. Revalidación online antes de datos/caché/sync; dispositivos offline no reciben revocación instantánea y conservan el límite de 7 días y purga al vencimiento.
- No añadir vencimiento por inactividad online. Mantener access 15 min, refresh absoluto 30 días desde alta con rotación no extensiva, máximo 5 sesiones y revocación efectiva. Última actividad es informativa; no sustituye validación de sesión. No prolongar el plazo offline ni eliminar bloqueo local del dispositivo.
- APPROVAL: espera mínima de 60 s entre emisiones sucesivas por reenvío y máximo 2 reenvíos por cuenta en ventana móvil de 15 min, compartida entre sesiones y solicitudes; mantener 5 intentos erróneos acumulados por desafío. Rotar código, invalidar anterior y mantener TTL de 3 minutos para el nuevo código, sin ampliar propuesta NLU de 5 minutos. No retroceder contadores ni eludir bloqueo por reenvíos concurrentes. LOGIN conserva 120 s y 3/30 min, TTL 10 min. Límite global adicional de altas de desafíos, comprobante y recuperación tras bloqueo pendientes P46.

## Actualización v1.34 — decisiones vigentes
- Idiomas de la aplicación desde primera versión: español e inglés para web y móvil; internacionalizar interfaz, formularios, errores, fechas, calendario, estados, textos accesibles y mensajes del sistema dirigidos al usuario (incluidos avisos y correos según flujo). Códigos de API/estados/IDs estables no traducibles; textos de usuario, nombres, expedientes, categorías y modalidades personalizadas no se traducen automáticamente. Mantener AM/PM, semana inicia lunes y zona horaria según decisiones previas; localizar presentación sin modificar instantes ni autorizaciones. Recursos de traducción completos y pruebas en ambos idiomas; no exponer datos confidenciales en recursos, logs ni proveedores de traducción externos. v1.35 confirma i18next y react-i18next, español de México predeterminado modificable y preferencia independiente por dispositivo. Locale inglés en-US confirmado v1.36; mecanismo seguro de persistencia pendiente. NLU, STT y TTS inicialmente en español; inglés en una fase posterior, sujeto a evaluación y autorización. No prometer interpretación inglesa no validada; explicar limitación claramente en interfaz en inglés y conservar agenda manual.

## Actualización v1.35 — decisiones vigentes
- i18next y react-i18next confirmados para web y móvil. Español de México (es-MX) predeterminado y modificable; inglés disponible desde MVP de la interfaz. Preferencia de idioma independiente por dispositivo: cambiarlo en uno no altera otro ni la configuración de tema o zona horaria. Recursos locales versionados de ambos idiomas, sin traducción automática de contenido privado, IDs o códigos API. Locale inglés en-US confirmado v1.36; namespaces, formato de traducciones, mecanismo de persistencia seguro y gestión de plantillas de correo/push pendientes. No usar LocalStorage/sessionStorage ni persistencia privada web para recordar idioma; evaluar almacenamiento de preferencia no sensible compatible con política aprobada, sin introducir identificadores de sesión. No asumir sincronización de preferencias. Incluir estados de carga, errores, accesibilidad, pluralización, fallback es-MX y pruebas de textos faltantes; AM/PM y lunes permanecen. Validar cambios sin alterar datos, permisos ni instantes; recursos necesarios disponibles offline móvil.
- NLU, STT y TTS inicialmente en español; inglés del asistente inteligente se pospone a versión posterior, no es requisito funcional del MVP. En interfaz inglesa mostrar aviso localizado de que comandos de texto/voz funcionan en español; mantener toda agenda manual bilingüe. No ejecutar mutaciones si el comando no se comprende; no traducir instrucciones automáticamente ni enviar audio/texto a servicios externos. Si se usa el NLU desde interfaz inglesa, distinguir textos del sistema localizables de interpretación/transcripción y respuesta hablada en español. Motor STT/NLU EC2, TTS: evaluar Piper en español (v1.47), selección y ubicación pendientes; no ampliar dataset a inglés, entrenar ni desplegar sin autorización. Plan de expansión, fecha, detección de idioma y tratamiento de comandos mixtos pendientes; conservar confirmaciones, privacidad vocal y permisos.

## Actualización v1.36 — decisiones vigentes
- Interfaz web/móvil: es-MX predeterminado y modificable, inglés de Estados Unidos en-US confirmado; i18next/react-i18next, preferencia por dispositivo. Usar recursos y formatos explícitos, no detección automática que sustituya es-MX ni traducción automática de datos. Mantener lunes, AM/PM y zona horaria; probar ambos locales y conservar instantes y autorizaciones. NLU, STT y TTS inicialmente en español; inglés del asistente es fase posterior. Persistencia segura, resolución de idioma en correo/push y namespaces siguen pendientes.

## Actualización v1.51 — seguridad y privacidad (histórica; entrega inicial supersedida por D1/D2)
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Recuperación excepcional: Sin correo ni códigos: procedimiento manual por operador autorizado, comprobación de identidad, auditoría y ningún acceso antes de verificar. No usar datos de agenda como prueba suficiente ni comunicar su contenido. Evidencias admisibles, roles, separación de funciones, plazos, canales, impugnación y ejecución segura siguen pendientes; mantener flujo excepcional deshabilitado hasta aprobarlos.
- Códigos de recuperación: La regla histórica de entrega al completar registro queda supersedida. D1/D2 vigente exige después del primer LOGIN una acción explícita autenticada de inicialización y devuelve los diez códigos una sola vez en respuesta protegida; la regeneración se rige por D3. Ver sección de decisiones aprobadas al inicio.
- Cambio de correo: Exigir contraseña, código en correo anterior y verificación del correo nuevo; revocar todas las sesiones al confirmar cambio. Vincular desafío a cuenta, propósito y destino; no modificar hasta completar requisitos, controlar unicidad y concurrencia, no activar vínculo por coincidencia de correo. Sin correo anterior usar procedimiento excepcional, no bypass. TTL de desafíos específicos y tratamiento de invitaciones anteriores pendientes.
- Verificación inicial: Vigencia de 24 horas desde emisión del desafío de registro, reloj del servidor; denegar a partir del vencimiento, aunque tarea de limpieza no corra. No confundir con invitación 48 h, LOGIN 10 min ni APPROVAL 3 min. Reenvío, formato y cuotas específicos pendientes.
- Reautenticación sensible: Obligatoria para cambiar contraseña o correo, regenerar códigos, solicitar eliminar cuenta y otros actos críticos de identidad. Mantener aprobación de citas con su código independiente; no extrapolar TTL APPROVAL ni reutilizar comprobantes a otros propósitos. Matriz de actos adicionales, mecanismo y vigencia exacta pendientes; validar actor y versión al commit.
- Segundo paso por correo: Mantener obligatorio para MVP, sujeto a revisión de riesgo antes de producción. Evaluar TOTP o passkeys posteriormente, sin adoptarlos todavía. Riesgos de phishing, compromiso de buzón y recuperación; no afirmar AAL2 NIST ni conformidad formal. Si riesgo no aprobado, bloquear producción afectada.
