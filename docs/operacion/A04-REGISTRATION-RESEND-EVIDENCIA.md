# A04 — reenvíos aprobados: implementación y evidencia local

Usuario aprobó rotación/cuotas/esperas/persistencia por identidad y añadió máximo
10 min al código reenviado sin superar las 24 h originales. No volver a pedir
esas decisiones. La aprobación no resuelve el contrato seguro de contraseña.

## Estado Git y alcance

Rama `codex/a04-registration-reservations`, base develop `7017e60`. Commits:

- `138d5d4`: code_expires_at separado y consumidor verifica ambas caducidades.
- `85da427`: cuotas y eventos durables sin FK a la reserva expirable.
- `3a3de61`: cupo y rotación dentro de una transacción.
- `7bb0600`: reclamo único y resultado del proveedor sin devolver cuota.
- `ca812e5`: vincular evento/desafío/digest y revalidar antes del proveedor.
- `928f1b4`: fronteras, fallos y cuotas tras reemplazo.
- `bd4642e`: solicitud con retorno vacío para resultados ordinarios.
- `8e56a59b4cd05fc6636ad3e1b9cc3f880418cd9e`: carreras rotación/verificación.

Todos los commits funcionales <=200 altas+bajas; sin push/PR/merge/despliegue.
La rama HTTP hermana y la de G05 no se integraron ni se copiaron implícitamente.

## Contratos internos y seguridad

`reserveRegistrationResend`: bloquea cuota y después desafío; evalúa reloj
una vez tras ambos locks. Espera desde max(creación, último evento); cualquier
evento futuro bloquea por cooldown. Cuenta todos los estados en la ventana
abierta a izquierda. Rotación y evento se confirman juntos; código generado
debe producir digest distinto al vigente. Conserva ID, intentos y expires_at.
code_expires_at=min(ahora+600 s, expires_at). Inicial conserva la vigencia de
registro previa; la nueva regla de diez minutos aplica al código reenviado.

`dispatchRegistrationResend`: lock evento y desafío, valida identidad, digest,
ambas caducidades, intentos y consumo antes de reclamar. Estados RESERVED →
SENDING → PROVIDER_ACCEPTED/PROVIDER_FAILED; estados finales y vínculo inmutables.
Un solo reclamante llama al callback, con ID de evento como clave idempotente.
No mantiene una transacción abierta durante la llamada externa. La revalidación
ocurre al reclamar, no puede cancelar un correo ya en tránsito si después cambia
el desafío. El consumidor vuelve a validar al usar el código.

Fallo conserva evento/cuota/digest; caída tras claim puede dejar SENDING, que
sigue contando. No hay retry automático ni reconciliación productiva aquí.
Aceptación del proveedor no significa entrega. Callback inyectado y simulado;
ninguna llamada a Resend real ni configuración de dominios/credenciales.
`requestRegistrationResend` retorna void para ausente, bloqueado, aceptación y
fallo ordinario del proveedor; errores de infraestructura siguen siendo errores.
Código solo en RAM del resultado/callback; DB conserva digest y metadatos.
El futuro adaptador HTTP debe mantener 202 neutro y nunca serializar esos objetos.
Esta rama no incorpora el router HTTP aún no integrado ni el parser pendiente.

## Pruebas y entorno

Windows, Node 24.22.3, pnpm 11.25.0, Prisma 7.10.1, PostgreSQL 18.7 con digest
`sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`.
Servidor final comprobado, puerto loopback, datos ficticios, 11 migraciones
deploy/generate PASS. Contenedor temporal retirado al terminar.

`pnpm test:coverage:all --maxWorkers=1`: PASS, 26 archivos/123 pruebas.
Contenido de código en bd4642e más las 63 líneas de tests luego confirmadas
exactamente en 8e56a59. V8 reportó 23 fuentes: sentencias 432/449 (96.21%),
ramas 262/282 (92.90%), funciones 59/60 (98.33%), líneas 400/411 (97.32%).
Typecheck/lint/formato/diff PASS. CI de estos SHA NO EJECUTADO.

Casos PASS: 119999/120000 ms, 1799999/1800000 ms de ventana, ganador único
inicial/último cupo; viejo código inválido, nuevo válido, intentos intactos;
rotación fallida no cambia fila ni evento; recorte al plazo original y rechazo
exacto; cuotas sobreviven repetición y reemplazo; tres fallos siguen agotando
cuota; proveedor llamado una vez, aceptación y error diferenciados internamente;
eventos expirados/consumidos/agotados/sustituidos no invocan proveedor; binding no
se puede cambiar; callback ve evento SENDING confirmado; retorno vacío uniforme.
Carreras con verificación correcta/quinto fallo terminan en estados serializables;
Promise.all no fuerza ambos órdenes y no se afirma que lo haga.

Revisión independiente detectó y se corrigieron una aserción atrapada dentro del
callback y falta de revalidación de eventos tardíos. Evidencia de P150 y parcial
AP49/AP83/AP85/AP1137/AP1138; no extrapolar los AP exclusivos de LOGIN.

## Estado real

Reenvíos internos implementados y probados con proveedor simulado. A04 sigue
PARTIAL: faltan parser/HTTP de dominio, contrato seguro de contraseña y cuentas,
proveedor real autorizado, pruebas E2E y restantes operaciones de identidad.
G05 sigue PARTIAL: esta V8 no demuestra agregación real con Jest/Istanbul ni
matriz completa de escenarios críticos. No se declara producción, RPO/RTO,
seguridad global ni porcentaje funcional por cobertura.

## Regresión P150 del acuse indeterminado

En `feature/a04-identidad-autorizacion` sobre `64530502f3f831e87fa92a1267fe19591dcd9fd7`
con los cambios locales, el proveedor sintético registra la aceptación y luego
lanza una excepción. El despacho devuelve `unconfirmed` y conserva `SENDING`
en PostgreSQL. Dos llamadas concurrentes y una posterior a la espera mínima
invocan al proveedor una sola vez para el mismo evento. HTTP devuelve 202 vacío
con `Cache-Control: no-store`, sin cookies, `Location` ni `Retry-After`, también
al repetir la solicitud de inmediato o consultar una identidad inexistente.

Linux, Node 24.22.3, pnpm 11.25.0, Prisma 7.10.1 y PostgreSQL 18.7 sintético.
El fixture aplica 21 migraciones en un esquema aislado. Contenedores con
`--pull never` y red `none` compartida para la conexión por loopback.

```sh
pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs \
  apps/backend/tests/registration-http.integration.test.ts \
  apps/backend/tests/registration-resend.integration.test.ts \
  apps/backend/tests/registration-guard.integration.test.ts
```

PASS, 26 pruebas en tres archivos. ESLint, Prettier y `git diff --check`
dirigidos PASS. Al restaurar el estado `PROVIDER_FAILED` en una copia temporal
dentro del contenedor y filtrar por `provider accepts and throws`, ambas
regresiones fallaron por recibir `PROVIDER_FAILED` donde esperaban `SENDING`.
Evidencia dirigida a P150. CI, cobertura consolidada y proveedor real
NO EJECUTADOS.
