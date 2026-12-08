# A04 — propuesta HTTP de sesiones y reautenticación

**Pendiente de aprobación.** D2 aprobó las rutas funcionales de reautenticación y regeneración. D3 exige sesión vigente, contraseña actual y verificación reciente por correo para regenerar códigos. Los cuerpos, respuestas y controles de transporte que siguen se proponen para revisión. Las rutas de renovación y cierre también son candidatas. [Decisiones D1–D3](SEGUNDO-FACTOR-Y-RESEND.md) · [Contrato general de API](CONTRATO-API.md)

## Rutas y respuestas propuestas

Prefijo `/api/v1/auth`. Los cinco POST requieren un objeto JSON estricto. El servidor elige el canal y deriva de la credencial validada el usuario y la sesión.

| POST | Credencial | Cuerpo | Éxito |
|---|---|---|---|
| `/refresh` | Refresh de la familia | `{}` | Web recibe `204` con dos cookies renovadas. Móvil recibe `200 {accessToken,refreshToken}`. |
| `/logout` | Refresh de la familia | `{}` | `204` una vez confirmada la revocación de esta sesión y su familia. Web expira ambas cookies. |
| `/reauth/start` | Access vigente | `{password}` | `202 {challengeId}`. El código se dirige al correo verificado de la cuenta. |
| `/reauth/start` para reenvío | Access vigente | `{challengeId,requestId}` | `202` vacío y neutro. El identificador de solicitud deduplica reintentos. |
| `/reauth/verify` | Access vigente | `{challengeId,code}` | `200 {proof}`. El comprobante opaco de un uso vence a los cinco minutos. |
| `/recovery-codes/regenerate` | Access vigente | `{proof}` | `201 {codes}` con diez códigos distintos. El servidor entrega el conjunto tras confirmar la transacción. |

`challengeId` y `requestId` son UUID. La contraseña sigue la política vigente. El servicio cuenta intentos de código incorrecto, incluso cuando el texto recibido tiene un formato inválido. El comprobante queda ligado a la cuenta, sesión y acción de regenerar. Se revalidan esas condiciones y el vencimiento después de adquirir los bloqueos. La sustitución completa del conjunto y el consumo del comprobante se confirman juntos. Si se pierde la respuesta, el estado de inicialización no permite recuperar los secretos. Para obtener otro conjunto se requiere una nueva reautenticación y una acción explícita del usuario. [Servicio D3](../../apps/backend/src/recovery-reauth.ts) · [Sesiones y reautenticación](SESIONES-Y-REAUTENTICACION.md)

## Canales y vigencias

- **Web.** Las credenciales viajan en las cookies `__Host-agenda_access` y `__Host-agenda_refresh`, con `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/` y sin `Domain`. Cada ruta utiliza el tipo de credencial indicado en la tabla y rechaza una cabecera `Authorization`. Las respuestas de renovación ajustan las expiraciones al plazo restante de la familia.
- **Móvil.** Usar `Authorization: Bearer` con el tipo de token indicado. El cliente guarda el access en RAM y el refresh en SecureStore. El adaptador rechaza cookies, `Origin` y cabeceras `Sec-Fetch-*`. La renovación sustituye el par una vez confirmada la respuesta.
- **Renovación y cierre.** El backend rota el par en una transacción, detecta reutilización del refresh consumido y revoca su familia. El access dura hasta 15 minutos y la familia hasta 30 días absolutos desde el alta. El cliente coordina una sola renovación en curso por sesión. El cierre online usa el refresh para permitir revocar con el access vencido. Un error de transporte deja la revocación remota sin confirmar. [LOGIN y cookies](CONTRATO-LOGIN-HTTP.md) · [Rotación transaccional](../../apps/backend/src/session-refresh.ts)

## CSRF web ligado a la sesión

Se propone `GET /api/v1/auth/csrf`, exclusivo del canal web, sin cuerpo. Después de LOGIN o de recargar la página, el cliente lo solicita con cookies y el servidor exige el `Origin` HTTPS exacto configurado. Valida en PostgreSQL que el refresh siga sin consumir y que la familia permanezca vigente. Responde `200 {csrfToken}` sin rotar credenciales. El cliente conserva el valor solo en RAM.

El servidor puede derivar el valor mediante HMAC-SHA-256 con clave dedicada, propósito CSRF y el identificador inmutable de la sesión. Así puede entregarlo a otra pestaña de la misma sesión sin invalidar la primera. En cada POST web autenticado se valida el origen y se compara `X-Agenda-CSRF` en tiempo constante con el valor de la **sesión que autoriza la operación**, antes de mutar estado. Para refresh se resuelve la familia incluso con access vencido y se conserva la detección de reutilización una vez validado el CSRF. La revocación o caducidad de la sesión invalida el uso del valor. El cambio también alcanzaría el POST existente de inicialización de códigos, que hoy usa el indicador fijo `1`. LOGIN previo al alta de sesión mantiene su protección de origen y preflight. [Frontera actual](../../apps/backend/src/auth-http-boundary.ts) · [Inicialización de códigos](CONTRATO-RECUPERACION-HTTP.md)

CORS permite credenciales solo para ese origen. El preflight admite el método correspondiente y las cabeceras necesarias, responde `204` y varía por origen, método y cabeceras solicitadas. Todas las respuestas, incluidos errores, usan `Cache-Control: no-store` y omiten ETag. Mantener credenciales, contraseña, códigos, comprobantes y token CSRF fuera de URL, mensajes de error, logs y telemetría.

## Errores y decisiones para aprobación

Errores vacíos y genéricos. `400` para JSON inválido, propiedades extra o query string, `413` por superar 32 KiB y `415` para tipo o codificación no admitidos. `401` para credencial ausente, expirada o inválida, o verificación denegada. `403` para origen, CSRF o canal rechazado. `503` para dependencia indispensable indisponible. Un reenvío con sesión válida conserva su respuesta neutra al alcanzar un límite. D1 conserva sus cuotas de LOGIN. Los límites del servicio de reautenticación corresponden a su propio propósito.

1. **Sesiones y CSRF.** Aprobar las rutas de refresh, logout y obtención del token CSRF, el uso del refresh para cierre, la cabecera por canal y la transición de la inicialización web a CSRF ligado a sesión. La implementación debe definir la gestión y rotación de la clave dedicada antes de habilitarla.
2. **Reautenticación.** Aprobar los cuerpos, estados y reenvío sobre `reauth/start` de la tabla. La rama local `feature/a04-reauth-http` ofrece un antecedente para esos esquemas. La frontera CSRF de esa rama requiere adaptación. Los umbrales operativos adicionales y la habilitación del proveedor real siguen sujetos a sus decisiones propias.

La verificación de cierre deberá cubrir renovación concurrente y reutilización, expiración absoluta, logout con access vencido, rechazo del CSRF de otra sesión, aislamiento de canales y regeneración atómica bajo concurrencia. Esta propuesta documental aporta el contrato a revisar. Los resultados de implementación y pruebas se registrarán en A04.
