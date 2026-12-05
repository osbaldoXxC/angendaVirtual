# A04 — contratos HTTP, dependencias y evidencia local

## Adaptador HTTP aislado — 2026-12-04

Código `11e6bd8a94a1efd973d15eb8a3e2e58cd2e03a38`, misma rama local
`codex/a04-http-auth`. `createRegistrationRouter`/`createRegistrationApp`
reciben un servicio obligatorio por tipo, sin implementación de dominio
predeterminada, persistencia, listener ni emisión de sesión. Conservan los
cuerpos aprobados `{email,password}`, `{email}`, `{email,code}`. Zod exige
objetos con esos campos string exclusivamente; no transforma correo, contraseña
o código ni decide el parser/sintaxis de dominio pendientes. No conectar a un
servicio que active contraseñas elegidas al iniciar reservas no verificadas.

Servicios ordinarios register/resend producen 202 vacío, verify solo con true
produce 204; false u otro resultado produce 400 vacío. Cuerpo inválido/JSON
malformado 400, payload sobre límite predeterminado de express.json (100 KiB)
413 y excepción de servicio 503, sin mensaje ni stack. Todas las respuestas
del adaptador usan Cache-Control no-store; no emite cookies ni escribe logs.
El dominio debe representar duplicados/cuentas existentes como resultados
ordinarios neutros, no excepciones diferenciables. No se afirma neutralidad de
tiempos, limitación de tráfico ni protección CSRF de una aplicación completa.

Node 24.22.3/pnpm 11.25.0, Express 5.3.0/Zod 4.6.7 en Windows. Pruebas con
HTTP real en puerto loopback efímero y servicios ficticios: 202 idéntico para
dos identidades ficticias, rechazo estructural antes de servicio, JSON inválido,
204/400 y excepción saneada PASS (3 casos). Typecheck/lint/formato PASS;
suite base completa 14 archivos/44 pruebas PASS. Regresión adicional de payload
excesivo PASS; archivo HTTP completo 4 pruebas PASS tras añadirla.

Es evidencia de transporte, no registro seguro ni E2E con PostgreSQL/Resend.
AP de registro/cuotas/propiedad siguen NO EJECUTADOS como flujo completo. No se
midió cobertura global tras la nueva fuente. A04/G04/G05 siguen PARTIAL.
Sin push/PR/merge ni despliegue. La decisión de cuerpos para establecer la
contraseña después de probar el buzón continúa esperando autorización específica.

Fecha de revisión: 2026-12-04. Rama local `codex/a04-http-auth`, basada en
`develop` limpio, SHA `7017e60c5f99b8e023da82fc057bb8c39a4c4d80`.
El commit local de dependencias es
`e3a75529153e1e614889d76fcfe3202cb6e78112`; no se hizo push, PR ni merge.

## Decisiones confirmadas y límite de seguridad

El usuario aprobó estas rutas y códigos de estado:

- `POST /api/v1/auth/register` con `{email,password}`, 202 neutro para
  solicitudes válidas.
- `POST /api/v1/auth/email/resend` con `{email}`, 202 neutro para solicitudes
  válidas.
- `POST /api/v1/auth/email/verify` con `{email,code}`, 204 si verifica. Los
  errores no revelan estado de cuenta; rechazar cuerpos malformados sin
  enumeración.

Se aprobó mantener cuentas no verificadas sin actualizar su contraseña ni
reemplazar su desafío al repetir registro; un único desafío activo, solo
reenvíos dentro de las cuotas, reserva liberada al cumplir 24 h y contadores de
intentos no reiniciados por reenvío/rotación.

La verificación de correo por sí sola no establece que la contraseña inicial
la eligió quien controla el buzón. No persistir/activar la contraseña enviada
por quien inició una reserva no verificada. Propuesta recomendada para vincular
la credencial al titular que completa la prueba del buzón: cambiar registro a
`{email}` y verificación a `{email,code,password}`; consumir el desafío y
crear la cuenta/credencial en una transacción, almacenando únicamente el hash
de la contraseña elegida en el paso de verificación. Mantener rutas/status y
respuestas neutras aprobados. **Esto cambia los cuerpos aprobados y espera
autorización antes de implementar.** No se añadió código HTTP de registro.

Alternativa con mayor superficie: conservar los cuerpos actuales, descartar
siempre la contraseña recibida en `register`, hacer que `verify` solo consuma
el código y emita una prueba de finalización de un solo uso en cookie
`HttpOnly; Secure; SameSite`, y añadir `POST /api/v1/auth/credential/complete`
con `{password}`. Solo esa ruta crearía la credencial. Evita guardar la clave
antes de verificar, pero añade ruta, cookie, protección CSRF, expiración y
pruebas de replay; el campo `password` de `register` se vuelve engañoso. Ambas
opciones siguen expuestas si el titular entrega el código a un tercero; email
OTP no evita phishing ni compromiso del buzón y no autoriza producción.

## Auditoría de dependencias

| Paquete directo | Versión exacta | Uso | Licencia declarada |
|---|---:|---|---|
| Express | 5.3.0 | Producción | MIT |
| Zod | 4.6.7 | Producción | MIT |
| `@types/express` | 5.0.6 | Desarrollo/tipos | MIT |

El lockfile registra Express con Node `>=18`; se verificó carga y versión
instalada usando Node 24.22.3, compatible con el motor. Express y Zod cargan
como módulos y sus APIs principales son funciones disponibles. Se fijaron
versiones exactas. Integridades del lock: Express
`sha512-qCqy1xSoaugxOD4IVHb1ZWdkvCF2W3aE2okKouWj8VwJ+ztskSiXoBnCSJqfKT+cVPJhuJqe9YLbY425+Zh00g==`;
Zod
`sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==`.
El lockfile completo tiene SHA-256
`1B90DC23D81D192FA1162F5F6D6413F18E5B4900B95A74520C20E8EC8B6182BA`.
Se revisaron la versión Express 5.3.0 firmada y su nota de `qs`, la versión
Zod 4.6.7 firmada y el aviso de seguridad Zod, corregido desde 4.6.6; la
resolución fijada de Zod es 4.6.7. El `qs` resuelto es 6.17.1. Fuentes
primarias: [release Express](https://github.com/expressjs/express/releases/tag/v5.3.0),
[release Zod](https://github.com/colinhacks/zod/releases/tag/v4.6.7),
[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).

La excepción única solicitada por el usuario cubrió solo
`apps/backend/package.json` y `pnpm-lock.yaml`: 600 adiciones y 1 eliminación.
El mensaje del commit documenta el motivo. No se aplicó la excepción a ningún
otro cambio.

## Comandos y resultados

Entorno local Windows, Node 24.22.3 y pnpm 11.25.0:

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | PASS; sin cambios al lockfile |
| `pnpm store status` | PASS; paquetes del almacén sin alteraciones |
| `pnpm audit --prod` | PASS; no vulnerabilidades conocidas |
| `pnpm audit` | PARCIAL; un LOW en `minimatch@11.0.9`, dependencia de desarrollo de ESLint/TypeScript-ESLint, presente ya en `develop` SHA base |
| `pnpm typecheck` | PASS |
| `pnpm lint` | PASS |
| `pnpm format:check` | PASS |
| `pnpm test` | PASS; 13 archivos, 41 pruebas existentes |

La suite corresponde a la base existente y no cubre rutas HTTP nuevas. No se
registran pruebas de API, integración PostgreSQL ni cobertura específica de
este flujo; no afirmar G04/G05 completos. El hallazgo LOW del árbol de
desarrollo se conserva visible; la auditoría de producción añadida pasa.

## Casos AP aplicables al registro

Asignación preliminar para esta ruta: AP48–AP49 (no acceso antes de verificar y
no reutilizar prueba), AP65–AP67 (entrega simulada, reintento y ausencia de
secretos), AP71–AP72 (correo verificado sin sesión plena), AP83–AP85 (código
incorrecto/vencido/reutilizado, separación de propósito y concurrencia),
AP1137–AP1139 (vencimiento y propósito), AP486–AP487 (contraseña comprometida
y no exponerla a terceros). Añadir a esos casos las expectativas aprobadas de
respuesta neutra, duplicado y una reserva/desafío por identidad; no crear IDs
AP nuevos. Todos siguen NO EJECUTADO para el flujo HTTP porque aún no existe.

## Estado de gates y siguiente paso

G01 PASS para el alcance y las decisiones expresas de esta continuación.
G02 PARTIAL mientras no se apruebe el ajuste de cuerpos necesario para
establecer la contraseña después de probar el buzón. G03 PASS para
typecheck/lint/formato de la base actual. G04 PARTIAL (sin pruebas HTTP del
flujo), G05 PARTIAL (agregación global V8/Istanbul no verificada), G06 PARTIAL
(hallazgo LOW de desarrollo y revisión de riesgo de correo pendiente), G07
PARTIAL (sin revisión jurídica para datos reales). A04 permanece PARTIAL.

Después de resolver el contrato seguro, implementar únicamente el flujo
aprobado, mapear AP concretos, agregar pruebas críticas con datos ficticios y
registrar SHA/entorno/resultados. Push, PR, merge y despliegue requieren
autorizaciones independientes.

## Actualización del contrato y canonicalización HTTP — 2026-12-05

Esta actualización sustituye los estados históricos de cuerpos, parser y G02
descritos arriba, que correspondían a la revisión anterior del adaptador. La
aprobación posterior del usuario fijó estos cuerpos para el flujo:

- `POST /api/v1/auth/register` recibe `{email}`.
- `POST /api/v1/auth/email/resend` recibe `{email}`.
- `POST /api/v1/auth/email/verify` recibe `{email,code,password}`.

Las respuestas aprobadas siguen siendo 202 neutro para registro/reenvío válido
y 204 únicamente tras verificar correctamente. El contrato de código ahora
implementa el perfil P150 aprobado: conserva exactamente el local-part ASCII
dot-atom, convierte el dominio IDNA a ASCII en minúsculas, no recorta ni
transforma el código, y rechaza entrada inválida con 400 antes de invocar el
servicio.

En la rama `feature/a04-contrato-http-seguro`, el commit
`e934e201c1ef2b35b5e97d92628e20e98ee5f49a` sustituyó la validación que
descartaba el resultado del parser por una transformación Zod que pasa la
identidad canónica a register, resend y verify. El test HTTP comprueba
`Owner+Tag@Bücher.Example` como
`Owner+Tag@xn--bcher-kva.example` en las tres rutas y rechaza correo inválido
antes del servicio.

Verificación local en Windows (Node `24.22.3`, Vitest `5.1.1`): `vitest run`
PASS (15 archivos, 84 pruebas),
`prettier --check` PASS, ESLint PASS y `tsc --noEmit` PASS. Para el typecheck
se generó Prisma Client 7.10.1 con una URL ficticia de loopback; no se conectó a
una base. `git diff --check` PASS; el worktree quedó limpio después del commit.
Esto prueba el transporte sintético, no el flujo E2E con el servicio de dominio,
la entrega del correo ni PostgreSQL. A04 y sus gates siguen PARTIAL; no hubo
push, merge ni despliegue.
