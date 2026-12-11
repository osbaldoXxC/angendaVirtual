# Propuesta: listado de sesiones en identidad y agenda

Estado: propuesta sin validar. La copia de `agenda-identity-http.ts` parte del
árbol de lectura `a4975dc4254a7f6a0b16ad0656682a7de6d245a0` con cambios locales
previos, incluida la composición del ciclo de sesión. Cuando se configura
`lifecycle`, monta también el router de gestión existente con el mismo Prisma,
reloj, canal, clave CSRF y journal. El listado `GET /api/v1/auth/sessions` exige
access vigente y journal compatible; el router valida cuenta y sesión en la
transacción. Sin `lifecycle` no se monta el router.

Esta propuesta no inyecta cierre supervisado. La ruta existente de revocación
`DELETE /api/v1/auth/sessions/:id` puede alcanzar sus comprobaciones previas,
pero responde 503 cuando se requiere el cierre, sin ejecutar la revocación. El
cercado del cierre supervisado está incompleto y su capacidad operativa no está
demostrada. No se elude ni se sustituye esa protección. No se afirma operación
productiva ni cierre de A04. La clave CSRF sigue siendo obligatoria y debe ser
dedicada y tener al menos 32 bytes, también para construir el canal móvil.

Antes de integrar, trasladar esta modificación al contrato vigente de sesiones
y revisar el diff frente al árbol actual. La validación posterior debe cubrir
listado con ambas modalidades de canal, autenticación y aislamiento por cuenta,
journal ausente o incompatible, revocación que falla cerrada, ausencia de rutas
sin `lifecycle` y regresión de agenda y ciclo de sesión. Pruebas, lint, build,
typecheck y CI: NO EJECUTADOS.
