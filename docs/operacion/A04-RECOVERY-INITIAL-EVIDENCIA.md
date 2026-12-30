# A04 — evidencia parcial de emisión inicial de códigos de recuperación

Estado: PARCIAL. Evidencia local interna de la decisión D1; no implementa
pantalla ni ruta protegida de entrega.

Base `develop`: `dc53267`. El servicio `issueInitialRecoveryCodeSet` requiere
sesión completa autenticada y serializa emisión con lock de cuenta antes de
validar sesión. Emite diez códigos CSPRNG, almacena sus verificadores y marca
la emisión inicial en una transacción. El marcador y el backfill histórico con
`MIN(created_at)` impiden volver a presentar códigos iniciales después de su
purga. Una emisión confiable previa de reemplazo también establece el marcador;
esto no convierte la API interna de reemplazo en ruta autorizada ni acredita
reautenticación: actualmente solo se ejercita en pruebas.

Las pruebas sintéticas reutilizan `completeLoginAndIssueSession` con un desafío
LOGIN sintético. Cubren sesiones inválidas, revocadas y vencidas; ocho intentos
concurrentes producen una única emisión; la salida tiene exactamente diez
códigos únicos CSPRNG y la base conserva digests, no los valores originales.
También verifican reintento tras purga y rechazo para una cuenta con historial.
Evidencia interna parcial para AP109/AP1131; no demuestra los flujos completos.

Verificación local: Windows, Node `24.22.3`, pnpm `11.25.0`, PostgreSQL
`18.7` sintético en loopback y datos ficticios. `pnpm --filter
@agenda-virtual/backend exec prisma migrate deploy`: 14 migraciones PASS.
Vitest (`vitest.full-coverage.config.mjs`, `--maxWorkers=1 --coverage`, alcance
`recovery-code-store.ts`, suites `recovery-initial.integration.test.ts`,
`recovery-codes.integration.test.ts` y `tests/recovery-codes.test.ts`): 10/3
pruebas PASS. V8: 48/50 sentencias (96%), 28/30 ramas (93.33%), 8/8 funciones
(100%) y 41/41 líneas (100%). `pnpm lint`, `pnpm typecheck`,
`pnpm format:check` y `git diff --check`: PASS. La primera corrida falló por
omitir el consentimiento explícito a la base sintética y por una invocación
desde el directorio de trabajo incorrecto; se corrigieron y repitieron las
invocaciones, con los resultados finales indicados.

No incluye pantalla o ruta protegida real, entrega visible, regeneración con
reautenticación implementada, proveedor real ni producción. El contrato
`verify email` conserva respuesta 204 vacía. AP109/AP1131 siguen parciales; no
se declara cierre de A04 ni de gates globales.
