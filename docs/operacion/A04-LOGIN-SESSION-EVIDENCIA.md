# A04 — evidencia parcial de finalización LOGIN y sesión

Estado: PARCIAL. Une consumo del desafío LOGIN y emisión de sesión dentro de una
transacción; no implementa contraseña, envío de correo ni HTTP.

Base: `d623632ebca6e21bd54d4bda012b19d2f9cdcba6` (`develop`). Código verificado:
`6a16b2c43c1f1bef6ff6083d5d0dd5e25f39e3a7` (`codex/a04-login-session-completion`).
Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`; PostgreSQL 18.7 aislado con
imagen fijada por digest, puerto loopback efímero y datos ficticios.

`completeLoginAndIssueSession` ejecuta `verifyAndConsumeLoginChallenge` y
`issueAuthenticatedSession` en una sola transacción. Código erróneo contabiliza
su intento y no crea sesión. Un desafío correcto se consume una vez; llamadas
concurrentes producen una sola sesión. Si se requiere elegir una de las cinco
sesiones activas, el rollback conserva el desafío y el paso se reintenta con una
selección válida. Access y refresh se devuelven al caller una vez; la base guarda
solo sus digests. El caller debe transportarlos por el mecanismo seguro aprobado.

- `prisma migrate deploy`, `prisma generate`: PASS; 5 migraciones aplicadas.
- `pnpm test:integration:coverage`: PASS, 10 archivos / 41 pruebas. Módulo
  `complete-login.ts`: 92.85% sentencias, 75% ramas, 100% funciones y líneas.
- `pnpm test:coverage`: PASS, 9 archivos / 27 pruebas; reporte separado.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- Casos parciales para AP82, AP101 y AP108; límite de cinco sesiones también
  probado. No declaran PASS de LOGIN HTTP/E2E ni de AP101–AP108 como flujo entero.

Sin ejecutar: validación de contraseña/cuenta antes del LOGIN, emisión real y
entrega por Resend, sesión parcial HTTP, cookies/CSRF, respuesta móvil,
rate-limit de endpoint, test de correo, AP completos y revisión de riesgo. La
medición V8 unificada más reciente cumple las métricas actuales; G05 permanece
PARTIAL hasta verificar fixtures de agregación V8/Istanbul, según
`docs/operacion/G05-COBERTURA-V8-EVIDENCIA.md`. Faltan escenarios críticos de
extremo a extremo para cerrar A04.
