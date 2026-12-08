# A04 — transporte de renovación y cierre

El router opcional se monta mediante `createSessionHttpApp` al recibir sus
dependencias de ciclo de sesión. Sin ellas, sus rutas no están disponibles.
El servidor configura el canal, el reloj, una clave CSRF dedicada de al menos
32 bytes y una comprobación transaccional de protección de escritura.

| Ruta | Entrada | Resultado |
|---|---|---|
| `GET /api/v1/auth/csrf` | Cookie refresh web vigente y no consumida | `200 {csrfToken}` ligado a la sesión; canal móvil `404`. |
| `POST /api/v1/auth/refresh` | Refresh de la sesión y cuerpo JSON estricto `{}` | Web `204` con cookies renovadas; móvil `200 {accessToken,refreshToken}`. |
| `POST /api/v1/auth/logout` | Refresh de la sesión y cuerpo JSON estricto `{}` | `204` tras revocar la sesión; en web expira ambas cookies. |

Web usa cookies host-only `__Host-agenda_access` y
`__Host-agenda_refresh` con `HttpOnly`, `Secure`, `SameSite=Strict` y
`Path=/`. Los POST requieren origen aprobado y `X-Agenda-CSRF` calculado
para la sesión. El token se deriva por HMAC-SHA-256 de un propósito y del ID
de sesión, se compara en tiempo constante y no sustituye la validación en
PostgreSQL. Móvil usa `Authorization: Bearer <refresh>`, sin cookies ni
señales de navegador. Los tokens se devuelven al móvil solo tras el commit.
Las respuestas llevan `Cache-Control: no-store`.

La renovación bloquea refresh y sesión, valida la credencial y conserva el
vencimiento absoluto de la familia. Comprueba la protección de escritura
antes y después de rotar; si se pierde, revierte la transacción y responde
`503`. La dependencia de protección debe comprobar evidencia durable
vigente y conservar durante la transacción los bloqueos necesarios para que
la protección no pueda perderse entre comprobación y commit. El callback
sintético de pruebas no demuestra esa garantía operativa ni autoriza su uso
en producción.

La reutilización de un refresh consumido revoca la sesión aun si la protección
de escritura ordinaria no está disponible. Logout también permite esta
contención y confirma la revocación antes de responder. La sincronización y
purga offline del cliente requieren la implementación móvil correspondiente.

Errores genéricos vacíos: `400` cuerpo o query inválidos, `401` credencial
ausente, vencida, revocada o reutilizada, `403` origen, canal o CSRF
rechazados, `413` tamaño excesivo, `415` formato no admitido y `503`
dependencia indisponible. Un refresh de resultado incierto no se reintenta
automáticamente sin verificar el estado; el cliente coordina single-flight.

## Verificación local parcial

Sobre la base `fb69ab1` con este cambio, Node 24.22.3 y PostgreSQL 18.7
sintético en loopback, se aplicaron 17 migraciones y pasaron cuatro suites de
sesiones y LOGIN, 18 pruebas. Pasaron TypeScript y ESLint dirigidos.
La protección RPO se simuló; recuperación operativa, dispositivos, cobertura
de módulo y CI no se verificaron.

La verificación independiente del 8 de diciembre de 2026 aplicó las 17
migraciones y ejecutó las suites de transporte de sesiones, renovación y
recuperación: 14 pruebas PASS con Node 24.22.3 y PostgreSQL 18.7 sintético.
Typecheck, ESLint y Prettier dirigidos y `git diff --check` pasaron. La primera
invocación de Prisma desde la raíz no localizó el esquema; desde
`apps/backend` con la configuración correspondiente pasó. La revisión de
seguridad mantiene pendiente demostrar que el control RPO real conserva los
bloqueos necesarios hasta el commit.
