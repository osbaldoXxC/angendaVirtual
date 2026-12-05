# A04 — contrato HTTP de registro seguro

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

Este contrato y el transporte no acreditan por sí solos PostgreSQL/HTTP E2E,
entrega real de correo, LOGIN, códigos de recuperación ni cierre A04.

## Evidencia del cambio de transporte

Base integrada: develop `16af195`, rama `feature/a04-contrato-http-seguro`.
Node 24.22.3/pnpm 11.25.0, sin nuevas dependencias. Typecheck/lint/formato
PASS; suite base 15 archivos/83 pruebas PASS. Pruebas específicas HTTP real
en loopback y parser: 2 archivos/42 PASS; V8 de esos dos módulos: sentencias
61/62 (98.38%), ramas 37/37 (100%), funciones 14/14 (100%), líneas 58/59
(98.30%). Es cobertura de alcance tocado conforme v2.1, no agregación global.

Casos: dot-atom/símbolos válidos, IDNA y local exacto; exclusiones de perfil,
límites SMTP, sintaxis URL/porcentaje, cuerpos anteriores rechazados, contraseña
solo al verificar, códigos sin normalización, contraseña malformada antes de
servicio, respuestas vacías y sin sesión. Los servicios del test HTTP son
sintéticos: no atribuirles la verificación PostgreSQL del worktree backend.
AP483–485 tienen evidencia parcial de entrada; AP49/AP72 requieren además la
composición con servicio real. E2E integrado/CI/proveedor real NO EJECUTADOS.
