# Código por correo y recuperación de identidad — v1.10

> Consulta v2.0: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: decisiones confirmadas; diseño de controles y contratos candidato hasta A01. No implementación.

## Autenticación
Contraseña válida → sesión parcial vinculada al usuario y propósito LOGIN → generar código aleatorio criptográfico y enviar por Resend a correo verificado → verificar desafío → consumir de forma atómica → emitir sesión completa web/móvil. Correo de registro tiene propósito distinto y no sustituye el desafío de acceso. No entregar códigos en HTTP ni registrar secretos. El código no es resistente a phishing; NIST SP 800-63B-4 excluye email como autenticador fuera de banda. Se conserva la elección, se documenta riesgo residual y se exige revisión antes de producción. No anunciar AAL2 por este diseño.

Controles candidatos: digest HMAC con secreto separado para códigos de baja entropía, comparación segura, expiración y contador de intentos atómicos, rate limiting por cuenta/IP/desafío, respuesta neutra contra enumeración, invalidación al reemitir, anti-replay, CSRF, sesión parcial sin acceso a agenda, redacción de logs. El worker de entrega usa secreto temporal cifrado y borrado tras entrega/expiración; nunca persistencia de texto plano. Resend y sus claves solo backend. Fallos de entrega no habilitan acceso. No guardar códigos, claves, tokens ni credenciales en localStorage/AsyncStorage.

## Recuperación
Códigos de recuperación de alta entropía, de un solo uso y almacenados como digest; emisión segura y presentación al usuario sin logs. El consumo es atómico, ligado a cuenta y sesión parcial; revocación/regeneración y auditoría. Si no tiene código, iniciar procedimiento de comprobación de identidad restringido, sin conceder sesión completa hasta satisfacer política aprobada; no confiar solo en datos de agenda, email comprometido o petición de soporte. Emitir 10 códigos de un solo uso por conjunto; no definir quién verifica, pruebas aceptadas, plazos, regeneración, revocación exacta de sesiones ni cambio de correo sin ADR. Propuesta de cierre: notificar al usuario por canal autorizado, revocar sesiones comprometidas y exigir nuevo establecimiento del segundo paso.

### D1 recibida — 2026-12-05

D1 establece que los diez códigos iniciales se muestran una sola vez tras el
primer LOGIN exitoso en una interfaz autenticada y protegida. Los códigos deben
generarse criptográficamente, ser de un solo uso y persistir solo como
verificadores. Regenerar requiere reautenticación e invalida atómicamente el
conjunto anterior. Los originales nunca se envían por correo ni se incluyen
en logs o telemetría.

La entrega tras el primer LOGIN contradice v1.51, que establece entrega al
completar el registro. El momento de entrega queda bloqueado hasta confirmar
qué regla prevalece. La presentación protegida no define una ruta o mecanismo
HTTP y sigue prohibida la exposición por API de consulta. [D2 — LOGIN](SEGUNDO-FACTOR-Y-RESEND.md#decisiones-recibidas-d1d2--2026-12-05)

## Contratos candidatos
POST /auth/login inicia desafío (sin access/refresh completos); POST /auth/challenges/:id/verify y /resend con propósito validado; POST /auth/recovery/code consume código una vez; POST /auth/recovery/request inicia proceso sin privilegios; GET estado restringido. Nombres y esquemas finales pendientes A01. Tabla candidata auth_challenges (id,user_id,purpose,digest,expires_at,attempt_count,consumed_at), recovery_codes (user_id,digest,used_at,revoked_at) y identity_recovery_requests con acceso mínimo y auditoría sin evidencia sensible en logs. TTL del código LOGIN de 10 minutos y máximo 5 intentos incorrectos por desafío confirmados; tratamiento de entrada, TTL de otros propósitos, límites adicionales, identidad y retención pendientes.

Fuentes: https://pages.nist.gov/800-63-4/sp800-63b.html ; https://resend.com/docs .

## Política confirmada v1.8
Aplicar 600 segundos desde emisión del código LOGIN, verificar `now < expires_at`; al instante de expiración ya es inválido. Contabilizar intentos incorrectos válidos para ese desafío de forma atómica; el quinto invalida el desafío, sin acceso incluso con código correcto posterior. Consumir desafío correcto una sola vez; no extender caducidad por fallos. No equiparar el límite por desafío con un límite acumulado: la cuota de reenvíos LOGIN por cuenta está confirmada; límites adicionales de verificaciones por cuenta/IP, tratamiento de espacios y límites de nuevas emisiones siguen pendientes y deben cerrarse antes de producción. El conjunto tiene 10 códigos de recuperación de un solo uso; no emitirlos por email de acceso ni exponerlos por API de consulta. Regeneración y prueba de identidad pendientes. Ver AUTORIZACIONES-PRUEBAS.md AP101–AP110.
## Aplicación v1.9 — acceso y reenvíos
Código de 8 caracteres alfanuméricos generado con CSPRNG. Generar con mayúsculas y números, excluir O, 0, I y 1; no asumir exclusiones adicionales ni política de normalización de texto pegado. Nunca exponer el código fuera del correo autorizado ni en logs. Mantener 600 s y cinco fallos por desafío, consumo atómico y 10 códigos de recuperación.
Controlar reenvío LOGIN por cuenta, no por pestaña, IP o identificador de desafío solamente. Espera mínima de 120 s entre reenvíos y máximo 3 en cualquier ventana de 1800 s; usar reloj del servidor y operación atómica durable que reserva el envío antes de encolarlo, con idempotencia de reintentos. La emisión inicial no es un reenvío; política del primer reenvío tras emisión inicial, límites de nuevas emisiones y agotamiento acumulado aún deben aprobarse. Rechazar solicitudes que excedan la cuota sin encolar otro correo; respuesta neutra anti-enumeración. Definir frontera de ventana y contrato de Retry-After en A01; propuesta técnica: intervalo (now-1800, now], permitir cuando se cumple exactamente la espera. No reiniciar cuotas al cambiar desafío/dispositivo. No usar el reenvío para evadir el quinto fallo; el código anterior queda invalidado y el nuevo vence en 10 minutos sin reiniciar el contador acumulado del desafío; límites globales y recuperación concreta deben cerrarse antes de implementar el flujo afectado. No confundir con verificación de correo o invitación.

## Aplicación v1.10
- LOGIN v1.10: 8 caracteres A–Z/0–9, excluir O, 0, I, 1; reenvío permitido rota código y vence en 10 minutos, conserva los fallos acumulados y las cuotas de 120 s y 3/30 min por cuenta. No reactivar desafío agotado, no aceptar código anterior; rotación, verificación y contador deben serializarse. No confundir con registro/invitaciones.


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

## Aplicación v2.0 — política técnica de entrada A04

Conservar el mínimo aprobado de 12 puntos de código. Aceptar hasta 4096 unidades UTF-16 previas a NFC y hasta 1024 puntos de código Unicode resultantes. Admitir Unicode y espacios; no recortar, truncar ni cambiar mayúsculas. Rechazar secuencias UTF-16 malformadas. Usar los mismos bytes UTF-8 NFC al comparar contra el detector privado y al derivar el hash en registro, LOGIN, cambio y recuperación. El helper y pruebas unitarias están en `apps/backend/src/password-input.ts` y `tests/password-input.test.ts`; los flujos aún no están implementados. El máximo y uso de NFC se justifican en `docs/decisiones/ADR-A04-IDENTIDAD-BORRADOR.md` según NIST SP 800-63B-4; no declara conformidad formal.

## Actualización v1.51 — seguridad y privacidad
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Recuperación excepcional: Sin correo ni códigos: procedimiento manual por operador autorizado, comprobación de identidad, auditoría y ningún acceso antes de verificar. No usar datos de agenda como prueba suficiente ni comunicar su contenido. Evidencias admisibles, roles, separación de funciones, plazos, canales, impugnación y ejecución segura siguen pendientes; mantener flujo excepcional deshabilitado hasta aprobarlos.
- Códigos de recuperación: Entregar 10 códigos de un solo uso al completar registro seguro; regeneración con reautenticación invalida todos los anteriores atómicamente. Generación/verificación segura, no guardar texto claro ni registrar en logs; no habilitar sesión evitando los pasos de identidad. Formato, almacenamiento y recuperación concreta siguen sujetos a auditoría.
- Cambio de correo: Exigir contraseña, código en correo anterior y verificación del correo nuevo; revocar todas las sesiones al confirmar cambio. Vincular desafío a cuenta, propósito y destino; no modificar hasta completar requisitos, controlar unicidad y concurrencia, no activar vínculo por coincidencia de correo. Sin correo anterior usar procedimiento excepcional, no bypass. TTL de desafíos específicos y tratamiento de invitaciones anteriores pendientes.
- Verificación inicial: Vigencia de 24 horas desde emisión del desafío de registro, reloj del servidor; denegar a partir del vencimiento, aunque tarea de limpieza no corra. No confundir con invitación 48 h, LOGIN 10 min ni APPROVAL 3 min. Reenvío, formato y cuotas específicos pendientes.
- Reautenticación sensible: Obligatoria para cambiar contraseña o correo, regenerar códigos, solicitar eliminar cuenta y otros actos críticos de identidad. Mantener aprobación de citas con su código independiente; no extrapolar TTL APPROVAL ni reutilizar comprobantes a otros propósitos. Matriz de actos adicionales, mecanismo y vigencia exacta pendientes; validar actor y versión al commit.
- Segundo paso por correo: Mantener obligatorio para MVP, sujeto a revisión de riesgo antes de producción. Evaluar TOTP o passkeys posteriormente, sin adoptarlos todavía. Riesgos de phishing, compromiso de buzón y recuperación; no afirmar AAL2 NIST ni conformidad formal. Si riesgo no aprobado, bloquear producción afectada.

## Decisión aprobada P150 — correo y verificación inicial

Decisión explícita del usuario: conservar exactamente el local-part del correo;
normalizar solo el dominio mediante IDNA y minúsculas. No transformar puntos ni
sufijos `+`. La unicidad y búsqueda respetan el local-part exacto y no lo
convierten a minúsculas. La aprobación de esta alternativa conservadora
sustituye la recomendación previa de convertir todo el correo a minúsculas.
Referencias primarias: [RFC 5321 §2.3.11](https://www.rfc-editor.org/rfc/rfc5321.html#section-2.3.11)
y [RFC 6530 §3.1](https://www.rfc-editor.org/rfc/rfc6530.html#section-3.1).

Para el desafío de verificación de registro: código de ocho caracteres del
alfabeto A–Z/2–9, máximo cinco intentos, vigencia aprobada de 24 horas,
reenvío no antes de 120 segundos y máximo tres reenvíos por cuenta en cualquier
ventana de 30 minutos. Los contadores de este propósito son independientes de
LOGIN y APPROVAL. Aplicar reloj de servidor, límites atómicos por cuenta y
denegación desde el instante de vencimiento. La aprobación posterior de A04
precisa reenvíos de registro: rotar código dentro del mismo desafío e invalidar
el anterior; conservar intentos y vencimiento original de 24 h. El código
reenviado vence en min(reserva + 10 min, vencimiento del desafío). La vigencia
inicial previa no cambia en este corte. Primer reenvío desde emisión inicial
+120 s; siguientes desde el último reenvío reservado +120 s. Máximo tres en
(ahora-30 min, ahora], con reloj backend y reserva transaccional. Cuotas por
identidad normalizada independientes de dispositivo, repetición de registro y
reemplazo de reserva. No reenviar desafíos vencidos, consumidos o agotados.
Fallos del proveedor conservan cuota y rotación, sin afirmar entrega. Respuesta
externa neutra; no exponer resultados internos ni códigos. Evidencia local:
`docs/operacion/A04-REGISTRATION-RESEND-EVIDENCIA.md`.
Comparación/case de entrada HTTP, parser de correo, cuotas de nuevas emisiones,
Retry-After y vínculo seguro de contraseña siguen pendientes; no inferirlos de
LOGIN. La aprobación de reenvíos no autoriza proveedor real, push ni merge.
`apps/backend/src/registration-code.ts` implementa el helper de generación con
CSPRNG y digest HMAC-SHA256 con separación `REGISTRATION`, ligado al desafío;
usa comparación constante y exige clave de 32 bytes. Sus pruebas confirman el
alfabeto aprobado, los límites de entrada y que el digest no es intercambiable
con LOGIN. El helper no persiste desafíos ni habilita ruta, envío de correo o
producción.

## Contrato de registro seguro aprobado posteriormente

El usuario aprobó `POST /api/v1/auth/register` con `{email}` y respuesta 202
neutra; `POST /api/v1/auth/email/resend` conserva `{email}` y 202 neutra;
`POST /api/v1/auth/email/verify` recibe `{email,code,password}` y responde 204
si completa. No guardar contraseña al reservar. La cuenta y el hash de la
contraseña elegida al verificar deben crearse en la misma transacción que
consume el desafío. No emitir sesión completa por verificar correo.
Esta decisión sustituye la propuesta pendiente y los cuerpos anteriores de
register/verify, no las rutas ni los límites de reenvío aprobados.
Una repetición vigente conserva un único desafío sin reemplazo automático;
respuestas y errores no revelan existencia/verificación de cuenta. El código
reenviado solo rota mediante el flujo autorizado y no reinicia intentos.
Las evidencias de transporte previo corresponden al contrato anterior; la
adaptación del router/servicio y sus pruebas integrales siguen por implementar.
