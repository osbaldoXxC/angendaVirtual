# Arranque local del backend

El punto de entrada `pnpm --filter @agenda-virtual/backend dev` requiere una
base preparada y cliente Prisma generado previamente mediante el procedimiento
de migraciones autorizado. No crea ni modifica el esquema automáticamente.
Usa HTTPS y escucha en `127.0.0.1` por defecto; el arranque actual solo admite
`127.0.0.1` o `::1`. Este archivo no autoriza exponer
el servicio a otras computadoras ni desplegarlo. El control RPO mantiene las
escrituras ordinarias cerradas mientras no exista evidencia recuperable.

La configuración debe suministrarse por el entorno, sin añadir secretos al
repositorio:

- `DATABASE_URL`, `AGENDA_CHANNEL` (`web` o `mobile`),
  `AGENDA_HTTPS_ORIGIN`, `AGENDA_HTTPS_PORT` y opcional `AGENDA_BIND_HOST`.
- `AGENDA_TLS_KEY_PATH` y `AGENDA_TLS_CERT_PATH`: rutas absolutas a clave y
  certificado locales. Para web, el origen HTTPS debe coincidir con el origen
  visible del navegador autorizado por el backend.
- `AGENDA_PASSWORD_MANIFEST_PATH`, `AGENDA_PASSWORD_MANIFEST_SHA256`,
  `AGENDA_PASSWORD_RANGES_DIR` y `AGENDA_PASSWORD_RANGE_MAX_BYTES`: manifiesto
  local aprobado, su SHA-256, directorio y límite de tamaño por rango. El
  manifiesto es un objeto JSON de prefijos SHA-1 de cinco caracteres a hashes
  SHA-256 de cada archivo `<PREFIJO>.txt`; una entrada ausente o alterada falla
  cerrada. El hash de un archivo no acredita por sí solo la aprobación del corpus.
- `AGENDA_ADMISSION_POLICIES_PATH`: ruta absoluta a un JSON con las operaciones
  `login-start`, `login-resend`, `recovery-start`, `recovery-resend`,
  `registration-start`, `registration-resend`, `registration-verify`; cada una
  exige listas no vacías `identity`, `ip` y `global`, con objetos numéricos
  `{ "limit": ..., "windowMs": ... }`. Las cifras deben aprobarse para el
  entorno y no sustituyen las cuotas de emisión de LOGIN existentes.
  Además, `invitation-issue` exige listas no vacías `owner`, `recipient` y
  `global` con el mismo formato, sin IP inventada. La admisión usa HMAC de
  propietario y destinatario, y no convierte la aceptación del proveedor en
  entrega confirmada.
  Las operaciones de registro fallan cerradas antes de consultar cuentas,
  emitir correos o realizar derivación de contraseña. La IP procede del socket,
  no de cabeceras reenviadas; detrás de un proxy reflejaría al proxy, por lo que
  hace falta un diseño de confianza explícito antes de emplearlo.
- Seis claves HMAC hexadecimales distintas de al menos 32 bytes:
  `AGENDA_LOGIN_HMAC_HEX`, `AGENDA_LOGIN_IP_HMAC_HEX`,
  `AGENDA_REGISTRATION_HMAC_HEX`, `AGENDA_RECOVERY_HMAC_HEX` y
  `AGENDA_ADMISSION_HMAC_HEX` y `AGENDA_INVITATION_HMAC_HEX`.
- `RESEND_API_KEY` y `RESEND_FROM`: credenciales y remitente autorizados del
  proveedor de correo. La aceptación por el proveedor no confirma entrega.
- Opcionalmente, `AGENDA_APPROVAL_HMAC_HEX` habilita la composición de aprobación
  de cambios de texto. Exige una clave distinta de las demás y una sección
  `approval` en `AGENDA_ADMISSION_POLICIES_PATH`, con `start` y `resend`; cada
  operación necesita listas no vacías `user`, `session` y `global` de objetos
  `{ "limit": ..., "windowMs": ... }`. No existen cuotas predeterminadas.
  RPO sigue bloqueando las escrituras sin evidencia recuperable. Se requieren
  las migraciones 045–057; la aprobación y reasignación aún no están validadas.
- Opcionalmente, solo con `AGENDA_CHANNEL=mobile`, `AGENDA_PUSH_AES_KEY_HEX` (exactamente
  32 bytes) y `AGENDA_PUSH_HMAC_HEX` (al menos 32 bytes), ambas distintas
  entre sí y de todas las demás claves. El router de registro/revocación se
  monta exclusivamente en móvil y requiere migración 025 preparada mediante
  el gate de migraciones. Las claves se suministran juntas; sin ellas no se
  monta el registro push y la agenda móvil puede funcionar sin notificaciones.
  Este registro no conecta worker ni envía notificaciones; el envío futuro
  debe revalidar sesión, consentimiento y autorización del recurso.

No hay valores de desarrollo predeterminados ni proveedores ficticios. Si falta
configuración, el arranque falla. El código y sus dependencias no han sido
validados; los avisos sobre dependencias pares permanecen pendientes.
