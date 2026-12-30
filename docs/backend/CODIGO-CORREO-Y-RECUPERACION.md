# Código por correo y recuperación de identidad — v1.10

> Consulta v2.0: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

## Actualización W02-AUTH-RESET · 2026-12-28

El registro verifica la dirección. Al entrar con contraseña se exige código de acceso si falta una credencial de dispositivo válida para esa cuenta. La aprobación de cambios y la regeneración de códigos mantienen sus propios desafíos. El restablecimiento por correo es independiente del código de respaldo de 32 caracteres.

- «¿Olvidaste tu contraseña?» solicita un código mediante POST `/api/v1/auth/password/reset/start` con `email`. Para una dirección válida, 202 es una respuesta genérica, incluso si la cuenta no existe. No garantiza la entrega. Se limita por identidad, IP y volumen global. El reenvío espera 120 segundos, sustituye al anterior y conserva los intentos fallidos mientras el desafío siga vigente.
- POST `/api/v1/auth/password/reset/confirm` recibe `email`, `code` y `password`. El código de ocho caracteres vence a los diez minutos, admite cinco intentos fallidos y se guarda como HMAC vinculado a cuenta, credencial y desafío. Se aplica la política de contraseña del registro. Respuestas posibles incluyen 400 por formato, 403 por rechazo, 422 por contraseña comprometida y 503 por indisponibilidad.
- El éxito devuelve 204 sin iniciar sesión. El cambio atómico consume el código, revoca sesiones y desafíos de autenticación e invalida los dispositivos recordados. El siguiente ingreso requiere verificar el dispositivo otra vez.
- Migración `20261228000100_email_password_reset`. En la demo aislada solo hay avisos locales para identidades sintéticas permitidas y un catálogo reducido de prueba. El servidor ordinario requiere el catálogo verificado y transporte configurado.

## Antecedentes de diseño

## Autenticación
Contraseña válida → sesión parcial vinculada al usuario y propósito LOGIN → generar código aleatorio criptográfico y enviar por Resend a correo verificado → verificar desafío → consumir de forma atómica → emitir sesión completa web/móvil. Correo de registro tiene propósito distinto y no sustituye el desafío de acceso. No entregar códigos LOGIN por HTTP. La única excepción aprobada son los diez códigos de recuperación en la respuesta protegida, de una sola operación de inicialización solicitada expresamente; no registrar secretos ni incluirlos en URL. El código por correo no es resistente a phishing; NIST SP 800-63B-4 excluye email como autenticador fuera de banda. Se conserva la elección, se documenta riesgo residual y se exige revisión antes de producción. No anunciar AAL2 ni MFA conforme NIST por este diseño.

Controles candidatos: digest HMAC con secreto separado para códigos de baja entropía, comparación segura, expiración y contador de intentos atómicos, respuesta neutra contra enumeración, invalidación al reemitir, anti-replay, CSRF, sesión parcial sin acceso a agenda, redacción de logs. Para nuevas emisiones LOGIN aplican cuotas D1 por cuenta/IP; los controles operativos de admisión y abuso distribuido deben implementarlas de forma atómica y persistente. El worker de entrega usa secreto temporal cifrado y borrado tras entrega/expiración; nunca persistencia de texto plano. Resend y sus claves solo backend. Fallos de entrega no habilitan acceso. No guardar códigos, claves, tokens ni credenciales en localStorage/AsyncStorage.

## Recuperación
Códigos de recuperación de alta entropía, de un solo uso y almacenados como verificadores; D1/D2 define emisión inicial explícita autenticada y D3 su regeneración reautenticada. El consumo es atómico y ligado a cuenta. Si el usuario no dispone de código, iniciar un procedimiento restringido sin conceder sesión completa hasta satisfacer política aprobada; no confiar solo en datos de agenda, email comprometido o petición de soporte. Quién verifica, evidencias admisibles, plazos y cambio de correo excepcional siguen sujetos a decisión/auditoría. Notificar por canal autorizado, revocar sesiones comprometidas y exigir nuevo establecimiento del segundo paso conforme a política aplicable.

### D1 aprobada y precisada — 2026-12-06

D1 establece que, después del primer LOGIN exitoso, el usuario entra a la
sección de seguridad y solicita la emisión inicial mediante una acción
explícita autenticada. La operación protegida devuelve los diez códigos una
sola vez para mostrar, copiar o descargar de forma segura. Deben generarse
criptográficamente, ser de un solo uso y persistir solo como verificadores; la
emisión es atómica. Regenerar requiere reautenticación D3 e invalida
atómicamente el conjunto anterior solo al completar la nueva emisión. Los
originales nunca se envían por correo ni se incluyen en logs, telemetría o URL.

Esta decisión supersede la regla histórica v1.51 de entrega al completar el
registro y precisa la formulación anterior de presentación tras LOGIN: la
emisión no es automática. D2 enumera como referencias aprobadas
`GET /api/v1/auth/recovery-codes/status`,
`POST /api/v1/auth/recovery-codes/initialize`,
`POST /api/v1/auth/recovery-codes/regenerate` y las rutas de LOGIN/reauth
detalladas en `SEGUNDO-FACTOR-Y-RESEND.md`; no fija esquemas de solicitud,
respuesta ni errores. No exponer los códigos por una consulta de estado.
[D1/D2/D3 — LOGIN y recuperación](SEGUNDO-FACTOR-Y-RESEND.md#decisiones-aprobadas-d1d2d3--2026-12-06)

## Contratos candidatos
Las rutas de recuperación aprobadas como referencia se enumeran arriba y en `SEGUNDO-FACTOR-Y-RESEND.md`; sus esquemas y errores quedan por concretar. Tabla candidata auth_challenges (id,user_id,purpose,digest,expires_at,attempt_count,consumed_at), recovery_codes (user_id,digest,used_at,revoked_at) y identity_recovery_requests con acceso mínimo y auditoría sin evidencia sensible en logs. TTL del código LOGIN de 10 minutos, límites D1 y máximo 5 intentos incorrectos por desafío confirmados; otros límites operativos de admisión, tratamiento de entrada, identidad excepcional y retención pendientes.

Fuentes: https://pages.nist.gov/800-63-4/sp800-63b.html ; https://resend.com/docs .

## Política confirmada v1.8
Aplicar 600 segundos desde emisión del código LOGIN, verificar `now < expires_at`; al instante de expiración ya es inválido. Contabilizar intentos incorrectos válidos para ese desafío de forma atómica; el quinto invalida el desafío, sin acceso incluso con código correcto posterior. Consumir desafío correcto una sola vez; no extender caducidad por fallos. No equiparar límite por desafío con cuotas D1 de nuevas emisiones o reenvíos por cuenta/IP; tratamiento de espacios y operatividad de los límites sigue pendiente. El conjunto tiene 10 códigos de recuperación de un solo uso; no enviarlos por email ni exponerlos por API de consulta. Regeneración requiere reautenticación D3. Ver AUTORIZACIONES-PRUEBAS.md AP101–AP110.
## Aplicación v1.9 — acceso y reenvíos
Código de 8 caracteres alfanuméricos generado con CSPRNG. Generar con mayúsculas y números, excluir O, 0, I y 1; no asumir exclusiones adicionales ni política de normalización de texto pegado. Nunca exponer el código fuera del correo autorizado ni en logs. Mantener 600 s y cinco fallos por desafío, consumo atómico y 10 códigos de recuperación.
- LOGIN D1/D2: nuevos desafíos sujetos a límites atómicos de cinco por cuenta/30 min, 20 por IP/15 min y 60 por IP/hora; un desafío vigente por cuenta/intento, TTL 600 s y máximo cinco fallos. El primer reenvío se permite desde emisión inicial +120 s inclusive; máximo tres por cuenta/30 min. Reenviar invalida el código previo y conserva fallos y vencimiento, sin ampliar TTL. Los límites de admisión adicionales y la frontera HTTP siguen pendientes. No confundir con verificación de correo o invitación.

## Aplicación v1.10
- LOGIN v1.10 (histórico; TTL y primer reenvío actualizados por decisiones posteriores): 8 caracteres A–Z/0–9, excluir O, 0, I, 1; reenvío rota código, conserva fallos acumulados y cuotas de 120 s y 3/30 min por cuenta. La regla histórica de vencimiento a 10 minutos queda supersedida: se conserva el vencimiento original. El primer reenvío desde emisión inicial +120 s inclusive está confirmado; no cambia cooldown/cupo por cuenta, caducidad ni fallos. No reactivar desafío agotado ni aceptar código anterior; rotación, verificación y contador deben serializarse. No confundir con registro/invitaciones.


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
- Códigos de recuperación: Tras el primer LOGIN exitoso, permitir una acción de inicialización explícita desde sección de seguridad autenticada; la respuesta protegida presenta una sola vez diez códigos de un solo uso. Esta regla supersede v1.51 sobre entrega al completar registro y precisa que no es emisión automática. Regeneración exige reautenticación D3; reemplazar atómicamente al completar la emisión nueva. No guardar texto claro ni registrar secretos. Referencias de rutas D2, sin esquemas aprobados, están en la sección vigente inicial.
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
