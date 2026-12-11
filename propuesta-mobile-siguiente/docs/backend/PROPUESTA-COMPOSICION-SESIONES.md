# Propuesta de composición de sesiones y agenda

Estado: implementación propuesta, sin validar ni integrar. Base de lectura:
`a4975dc4254a7f6a0b16ad0656682a7de6d245a0`, con árbol de origen modificado.

La copia propuesta de `apps/backend/src/agenda-identity-http.ts` acepta la
opción `lifecycle: { csrfKey }` y monta bajo `/api/v1/auth` el router existente
de ciclo de sesión. Si se omite, mantiene la composición anterior y esas rutas
no se exponen. El router conserva su validación de clave de al menos 32 bytes;
el integrador suministra una clave CSRF dedicada, también en canal móvil, como
exige actualmente la fábrica del router. No se crean claves ni secretos aquí.

Comparte el mismo Prisma, reloj, canal, journal y comprobación transaccional
`isWriteProtected` de la agenda. El router existente conserva la protección de
escritura, el control de replay, la contención, el canal móvil sin cookies y los
controles de origen y CSRF para web. Sus rutas son `GET /auth/csrf`,
`POST /auth/refresh` y `POST /auth/logout`; su contrato detallado y sus límites
están en `docs/backend/CONTRATO-SESIONES-HTTP.md`. El router de gestión y cierre
remoto de otras sesiones no se integra en esta propuesta.

Sin journal compatible, el router falla cerrado con 503. El callback de
protección necesita evidencia durable y bloqueos transaccionales adecuados;
su mera reutilización no acredita RPO. Siguen vigentes las limitaciones de la
contención experimental, incluida la ausencia de una barrera de admisión común
demostrada. No se afirma protección productiva, cierre de A04 ni de M01/M02.
El cliente móvil, SecureStore, bloqueo nativo y purga offline siguen pendientes.

Antes de integrar, revisar el diff frente al archivo actual y actualizar
`CONTRATO-AGENDA-HTTP.md` y `CONTRATO-SESIONES-HTTP.md` con el comportamiento
efectivo. Verificar con PostgreSQL ficticio login, renovación, logout, replay,
aislamiento de canal, CSRF web, journal/protección no disponibles y ausencia de
las rutas cuando se omite `lifecycle`; comprobar regresiones de agenda y
registro, y validar key y configuración del despliegue. Pruebas, lint, build,
typecheck, cobertura, CI y dispositivos: NO EJECUTADOS.
