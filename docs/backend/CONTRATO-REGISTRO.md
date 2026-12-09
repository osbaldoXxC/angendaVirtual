# A04 — contrato HTTP de registro seguro

## Límites con LOGIN y recuperación

Las decisiones D1/D2/D3 aprobadas el 2026-12-06 no cambian este contrato HTTP de
registro: `/email/verify` continúa respondiendo 204 vacío y no concede sesión.
D1/D2 fija que, tras el primer LOGIN exitoso, la emisión inicial de códigos
requiere una acción explícita autenticada desde seguridad; una respuesta
protegida los entrega una vez. Supersede v1.51 de entrega al completar
registro. `POST /api/v1/auth/recovery-codes/initialize` está aprobado como
referencia de ruta, pero su cuerpo, respuesta y errores quedan por concretar.
No exponer códigos por consulta de estado. Este flujo separado no cambia
`/email/verify` ni su respuesta 204 vacía.

D2 establece reglas de desafío LOGIN, no de verificación de registro. No
trasladar a registro el TTL, la asociación al intento, ni la política de
emisión/caducidad de LOGIN. El contrato de registro y sus reglas de reenvío
permanecen separados.

Decisión explícita del usuario: register recibe solo correo; contraseña se
elige al verificar posesión del código. Sustituye los cuerpos anteriores sin
cambiar rutas, respuestas ni cuotas aprobadas. No emitir sesión por verificar.

| POST | Cuerpo estricto | Resultado ordinario |
|---|---|---|
| `/api/v1/auth/register` | `{email}` | 202 vacío y neutro |
| `/api/v1/auth/email/resend` | `{email}` | 202 vacío y neutro |
| `/api/v1/auth/email/verify` | `{email,code,password}` | 204 vacío si completa; 400 genérico si deniega |

No aceptar propiedades adicionales, roles, tenant ni contraseña inicial.
Cache-Control no-store; respuestas sin códigos, hashes ni cookies de sesión.
JSON malformado/estructura/perfil inválido: 400 vacío antes de llamar al
servicio. Payload excesivo: 413 vacío. Infraestructura indisponible: 503 vacío,
sin stack, secretos o datos de identidad. Neutralidad temporal y protección
global contra abuso requieren evidencia adicional; estos estados no la prueban.

## Perfil de entrada aprobado

- Correo: local-part ASCII dot-atom; conservar mayúsculas, puntos y sufijo +.
  Rechazar espacios externos, display names, comentarios, comillas, local-part
  internacionalizado y literales IP. No recortar ni cambiar el local-part.
- Dominio: IDNA ASCII en minúsculas y etiquetas DNS válidas; rechazar sintaxis
  URL/puerto/escape porcentual antes de domainToASCII. No usar conversión de URL
  como parser de buzón.
- Límites de transporte SMTP: local-part 64 octetos y buzón serializado hasta
  254 (path 256 contando delimitadores); dominio DNS hasta 253 sin raíz final.
  Fuentes: [RFC 5321 §4.5.3.1](https://www.rfc-editor.org/rfc/rfc5321.html#section-4.5.3.1),
  [dot-atom RFC 5322 §3.2.3](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.2.3).
- Código HTTP: exactamente ocho A–Z/2–9; sin trim ni cambio de mayúsculas.
  Malformados se rechazan antes de consultar una cuenta.
- Contraseña: política existente de preparePasswordInput (12–1024 puntos de
  código tras NFC, sin trim/case folding y Unicode bien formado). El detector
  local verificado de comprometidas y Argon2id corresponden al servicio.

## Atomicidad y alcance

El servicio debe consumir código, crear cuenta/agenda/credencial y guardar el
hash elegido al verificar en una transacción con rollback ante fallo. No
activar contraseña aportada por quien inició una reserva ajena. Mantener
unicidad de cuenta y respuesta neutra de duplicados. Los reenvíos conservan
las cuatro reglas aprobadas; ver A04-REGISTRATION-RESEND-EVIDENCIA.md.

La fábrica HTTP integrada `createRegistrationHttpApp` compone este contrato
con el servicio de registro usando Prisma, proveedor de correo, corpus de
contraseñas, HMAC y reloj como dependencias explícitas. No abre listener ni
despliega por defecto. La prueba local sintética
`apps/backend/tests/registration-http.integration.test.ts` valida la
composición HTTP; no acredita proveedor real, LOGIN, recuperación, producción
ni cierre A04.

## Evidencia de integración local — base `70ed00c`

Entorno Windows, Node 24.22.3 y pnpm 11.25.0. Instalación offline congelada,
generación de Prisma y 12 migraciones contra PostgreSQL 18.7 sintético en
loopback: PASS. La ejecución específica usó:

```text
node node_modules/vitest/vitest.mjs run --config vitest.full-coverage.config.mjs --maxWorkers=1 --reporter=dot --coverage --coverage.include=apps/backend/src/registration-http.ts --coverage.include=apps/backend/src/registration-router.ts --coverage.include=apps/backend/src/registration-service.ts apps/backend/tests/registration-http.integration.test.ts apps/backend/tests/registration-service.integration.test.ts tests/registration-router.test.ts tests/registration-email-input.test.ts
```

Resultado: 59 pruebas PASS en 4 archivos. V8 de los tres módulos incluidos:
95/98 sentencias (96.93%), 42/45 ramas (93.33%), 20/20 funciones (100%) y
89/91 líneas (97.80%). La fábrica aislada registró 80% sentencias, 50% ramas
(defensa de parser tras validación de transporte), y 100% funciones/líneas.
Lint, typecheck, format y `git diff --check`: PASS. La primera corrida falló
por un fixture con suffix incorrecto; corregido el fixture, la corrida final
pasó. El flujo cubierto incluye reenvío 202, invalidación del código previo,
verificación 204, respuesta neutra, compromiso 400 e indisponibilidad 503 con
rollback. Esto es cobertura local del alcance, no cierre global G05 ni prueba
de proveedor real. AP109/AP1131 y otros requisitos de recuperación permanecen
pendientes; A04 y G05 siguen PARTIAL.

## Evidencia del cambio de transporte

Antecedente histórico: la evidencia del cambio de transporte se obtuvo sobre
`develop` `16af195`, rama `feature/a04-contrato-http-seguro`; sus resultados y
limitaciones se conservan en el reporte operativo enlazado abajo. No describen
la fábrica integrada actual ni deben reutilizarse como cobertura de este
bloque.

Casos del reporte histórico: dot-atom/símbolos válidos, IDNA y local exacto;
exclusiones de perfil, límites SMTP, sintaxis URL/porcentaje, cuerpos anteriores
rechazados, contraseña solo al verificar, códigos sin normalización,
contraseña malformada antes de servicio, respuestas vacías y sin sesión. Los
servicios eran sintéticos; no atribuirles verificación PostgreSQL.
AP483–485 tienen evidencia parcial de entrada. AP49/AP72 requerían composición
con servicio real en ese checkpoint; la evidencia nueva se registra arriba.
AP109 y AP1131 siguen pendientes de recuperación segura y deben probarse en
su alcance aplicable. El checkpoint no cerraba G05, que permanece PARTIAL hasta
la agregación exigible por etapa.

## Composición HTTP de identidad

La fábrica `createSessionHttpApp` admite las dependencias de registro para
servir registro, LOGIN y recuperación inicial desde la misma aplicación.
El parser de registro se aplica a sus tres POST. LOGIN y recuperación
aplican sus propios controles de canal, origen y cuerpo. La verificación de
correo responde 204 sin cookies de sesión en ambas fábricas.

Verificación dirigida sobre `549961d` con el cambio local de composición,
Windows, Node 24.22.3 y PostgreSQL 18.7 sintético con 17 migraciones aplicadas.

- AP109 y AP1131 vinculados a D1/D2.
  `pnpm test:integration apps/backend/tests/login-http.integration.test.ts -t "registers an account"`
  pasó el caso de registro, verificación, LOGIN y entrega única de diez
  códigos en la misma aplicación. Quedaron cuatro casos fuera del filtro.
- `pnpm test:integration apps/backend/tests/registration-http.integration.test.ts`
  pasó los cuatro casos del contrato de registro en su fábrica independiente.

Esta evidencia corresponde al flujo sintético y a la composición HTTP.

### CORS de registro en aplicación compuesta

La app compuesta aplica el origen configurado y responde preflight en las tres rutas de registro. La fábrica aislada conserva su interfaz. En PostgreSQL 18.7 sintético con 17 migraciones y Node 24.22.3, la prueba dirigida de registro en login-http PASS y registration-http.integration.test.ts PASS (4 pruebas). ESLint, Prettier y diff check dirigidos PASS. Evidencia parcial, no cierre de A04.

### Guardia experimental y resultado del correo

Las escrituras de reserva, verificación y reenvío usan la transacción de la
misma autoridad de journal y generación experimental; su ausencia, generación
sellada o un cierre pendiente impiden admitir la escritura. La reserva y el
claim del reenvío se confirman antes de invocar al proveedor, fuera del bloqueo.
El contrato del proveedor ofrece un único acuse explícito, `accepted`, que se
registra como `PROVIDER_ACCEPTED` en una transacción protegida independiente.
Si el proveedor lanza una excepción, el resultado queda indeterminado y el
evento conserva el estado durable `SENDING`. Si la base de datos no confirma
la escritura del acuse, el resultado también queda indeterminado para quien
invocó el despacho. El despacho solo admite eventos `RESERVED`, por lo que no
vuelve a enviar ese evento. Según P150, registro y reenvío responden con 202
vacío, incluso con resultado indeterminado. Una falla de admisión previa se
rechaza.

El envío inicial no cuenta con un claim o acuse durable separado: una caída tras
la reserva puede dejar incierto si se invocó al proveedor. La repetición no
vuelve a enviar esa reserva, pero no permite determinar su entrega. Esta
composición experimental no acredita protección RPO global ni habilita el
supervisor o proveedor real.
