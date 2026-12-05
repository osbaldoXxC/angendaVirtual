# ADR-A04 — Modelo de sesiones y tokens opacos

- Estado: decisión técnica para implementación local; no habilita producción.
- Fecha: 2026-12-04.
- Alcance: sesiones autenticadas web/móvil, access, refresh, rotación y
  reemplazo por límite de cinco sesiones.
- Base: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md`,
  `docs/backend/SESIONES-Y-REAUTENTICACION.md` y A04.

## Decisiones

1. Access y refresh serán secretos opacos de 32 bytes CSPRNG, codificados en
   Base64URL canónico. PostgreSQL guardará únicamente SHA-256 hexadecimal; el
   texto claro solo se devolverá al emisor para entregarlo al cliente y no se
   registrará.
2. Cada access expira a los 15 minutos. La validación consulta token y sesión
   en PostgreSQL en cada operación protegida; no se aceptan claims ni caché
   como sustituto del estado vigente. Cada refresh reemplaza el verificador
   access vigente y puede invalidarlo antes de esos 15 minutos. Revocar la
   sesión invalida todos sus tokens inmediatamente en el backend.
3. Cada refresh exitoso consume el token previo e inserta otro en la misma
   transacción. Se conserva el digest consumido para detectar replay; presentar
   un refresh ya consumido revoca la sesión/familia completa. La expiración
   absoluta se fija al crear sesión y nunca se extiende: 30 días. Una sesión
   conserva como máximo un refresh no consumido y toda la familia hereda el
   vencimiento de la sesión. El cliente debe coordinar refresh con single-flight:
   una repetición concurrente del token anterior se trata como replay y revoca
   la sesión.
4. Hay como máximo cinco sesiones activas por usuario (`revoked_at IS NULL` y
   `expires_at > now`). La creación bloquea la fila del usuario y cuenta dentro
   de la transacción. Si ya hay cinco, no emite tokens hasta recibir una
   selección explícita de una sesión activa del mismo usuario; revoca esa
   sesión y crea la nueva en una transacción.
5. `device_label` es metadato descriptivo opcional, no prueba de identidad. No
   se almacenan IP completa ni User-Agent en esta implementación. `last_activity`
   se inicializa con la creación y se actualiza atómicamente en cada validación
   exitosa del access token; no se escribe ante token inválido/revocado/expirado.
   Es informativo y no agrega expiración por inactividad.
   para integrar la ruta.
6. Los tokens web y móvil se entregarán por el canal seguro que corresponda a
   cada cliente; no se implementa LocalStorage/sessionStorage. Cookies, CSRF,
   almacenamiento móvil, rutas y transporte de tokens se conectan en las tareas
   de cliente/API.

## Motivo

Los tokens aleatorios opacos dejan el estado y la autorización en el servidor y
permiten revocación inmediata sin confiar en claims obsoletos. Guardar solo el
verificador SHA-256 reduce la reutilización de tokens ante una lectura de la
base. La rotación con estado de tokens anteriores permite detectar reutilización
como requiere RFC 9700 para clientes públicos. El bloqueo de usuario serializa
la política de cupo sin expulsión automática ni seis sesiones transitorias.

## Evidencia y límites

- OWASP Session Management: recomienda identificadores generados con CSPRNG y
  al menos 128 bits; un verificador unidireccional es adecuado si la filtración
  de la tabla está en el modelo de amenazas.
- RFC 9700 §4.14.2: refresh para clientes públicos usa sender constraint o
  rotación y conserva estado para detectar replay.
- Referencias: [OWASP Session Management
  Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
  [RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14).
- Esta ADR no resuelve la aceptación del riesgo de email OTP, políticas de
  identidad/recuperación, dominios, cookies reales, ejecución HTTP, ni evidencia
  jurídica, operativa o de producción. Requiere pruebas ficticias y gates antes
  de cerrar A04.
