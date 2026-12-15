# Tablero de tareas

El plan maestro y las fichas correspondientes gobiernan alcance y dependencias. Asignar cada ticket a un solo agente, worktree y rama.

## Contratos compartidos congelados

| Archivo o ruta | Ticket responsable | Estado |
|---|---|---|
| Ninguno | — | Sin congelaciones registradas |

## TODO

### T-001 — [mecánico] Generar tests unitarios para validación de solapamiento
- **Objetivo:** cubrir casos de solapamiento en `timed-appointment-service.ts`.
- **No objetivos:** no cambiar la lógica de negocio ni el esquema Prisma.
- **Archivos permitidos:** `apps/backend/src/timed-appointment-service.test.ts` (nuevo).
- **Criterios de aceptación:** tests pasan; `pnpm --filter @agenda-virtual/backend test` verde.
- **Comando de verificación:** `pnpm --filter @agenda-virtual/backend test` y `pnpm verify`.
- **Modelo sugerido:** GPT-6 Luna.
- **Estado:** TODO. Desbloqueado tras F-000.

### T-002 — [implementación] Añadir campo `timezone` al editor de citas
- **Objetivo:** permitir seleccionar zona horaria en `AppointmentEditor.tsx`.
- **No objetivos:** no tocar el backend ni el schema Prisma todavía.
- **Archivos permitidos:** `apps/web/src/AppointmentEditor.tsx`, `apps/web/src/http.ts`.
- **Criterios de aceptación:** campo visible, enviado en `/api/v1/appointments/`; `pnpm verify` verde.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.1 Sol.
- **Estado:** TODO. Desbloqueado tras F-000.

### T-003 — [arquitectura] Diseñar cifrado offline móvil
- **Objetivo:** documento de diseño para el cifrado offline de `apps/mobile`.
- **No objetivos:** no implementar código.
- **Archivos permitidos:** `docs/arquitectura/CIFRADO-OFFLINE.md` (nuevo).
- **Criterios de aceptación:** documento con amenazas, claves, rotación y plan de pruebas.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6 Astra.
- **Estado:** TODO. Desbloqueado tras F-000.

## IN_PROGRESS

### T-004 — [pruebas/integración] Actualizar fixtures y contratos de integración de autenticación (29 fallos Linux) — [PR #61](https://github.com/osbaldoXxC/angendaVirtual/pull/61) · [5a67435](https://github.com/osbaldoXxC/angendaVirtual/commit/5a67435) (fix Windows)

- **Assignee/Machine:** A
- **Objetivo:** resolver los 29 fallos de integración de autenticación que bloquean el CI Linux del PR #61, distribuidos en cuatro archivos.
  - `apps/backend/tests/complete-login.integration.test.ts` (1 fallo). La expectativa está desactualizada. El contrato vigente devuelve `{ status: 'selection-required', sessions }`.
  - `apps/backend/tests/recovery-reauth.integration.test.ts` (13 fallos). Los fixtures omiten el `requestId` obligatorio.
  - `apps/backend/tests/registration-http.integration.test.ts` (4 fallos). El fixture HTTP no proporciona `channel` ni `admit`.
  - `apps/backend/tests/registration-service.integration.test.ts` (11 fallos). Falta `admit` en el fixture y la IP en las operaciones.
- **No objetivos:** no modificar código productivo de autenticación (`login-http`, `recovery-reauth`, `registration-*`, `auth-http-boundary`), debilitar validaciones de seguridad, eliminar pruebas ni añadir skips sin justificación. No tocar `schema.prisma`, migraciones ni configuración de seguridad. No añadir dependencias.
- **Archivos permitidos:** exclusivamente los cuatro archivos de prueba anteriores. Si un fallo nuevo requiere tocar otro archivo, detenerse y reportarlo.
- **Criterios de aceptación:**
  1. Las 29 pruebas afectadas pasan.
  2. Revisar una por una las aserciones negativas de OTP incorrecto, replay, lockout, expiración y revocación. Confirmar que cada una pasa por el comportamiento declarado en su nombre y descartar rechazos por causas ajenas.
  3. Confirmar el contrato de `complete-login` contra `login-http.ts` y `auth-http-boundary.ts` antes de cambiar la expectativa.
  4. Conservar todas las garantías de seguridad sin relajar ninguna validación.
  5. `pnpm verify`, `pnpm test:integration` y `pnpm test:coverage:all` pasan con PostgreSQL sintético en Linux y Windows.
- **Comando de verificación:** `pnpm verify && pnpm test:integration && pnpm test:coverage:all`
- **Modelo sugerido:** GPT-6.2 Sol, esfuerzo high. Escalar a GPT-6 Astra solo si aparece una contradicción crítica de seguridad entre servicio y prueba.
- **Modelo asignado por el orquestador:** GPT-6.2 Sol, esfuerzo high.
- **Estado:** IN_PROGRESS. Máquina A. PR encadenado a PR #61. La rama `fix/T-004-auth-integration-fixtures` parte de `develop` (74a36b9) y se rebasa sobre `codex/f000-verificacion` para usar la verificación de F-000. Integrar primero T-004 en esa rama y confirmar ambos jobs de CI antes de fusionar el PR #61 en `develop`.
- **Nota de riesgo:** si al corregir los fixtures aparecen fallos que apuntan a la lógica productiva de autenticación, detener T-004 y abrir T-005 con el diagnóstico. No corregir lógica de autenticación dentro de T-004.

## BLOCKED

## DONE

### F-000 — [fundacional] Dejar `pnpm verify` en verde
- **Objetivo:** resolver los cuatro fallos de tests web que impiden que `pnpm verify` termine en verde, sin borrar ni desactivar tests sin justificación.
- **No objetivos:** no implementar T-001/T-002/T-003; no tocar schema.prisma, migraciones ni configuración de seguridad; no añadir dependencias sin autorización.
- **Archivos permitidos:** los cuatro archivos de test que fallan, la configuración de Vitest/Playwright de `apps/web` y `apps/web/package.json` si hace falta un script.
- **Criterios de aceptación:** `pnpm verify` en verde; los cuatro archivos pasan o quedan correctamente marcados como skip con justificación escrita en el PR; ningún test se elimina sin justificación.
- **Comando de verificación:** `pnpm verify`.
- **Modelo sugerido:** GPT-6.1 Sol; escalar a GPT-6 Astra solo si Sol no resuelve un fallo de configuración de Playwright.
- **Estado:** DONE. `pnpm verify` terminó con código 0. Vitest registró 219 pruebas aprobadas y 41 omitidas. Las 9 pruebas web pasaron con `node:test`, incluidas las 3 de Edge con `playwright-core`.

## Plantilla de ticket

- **ID:**
- **Objetivo:**
- **No objetivos:**
- **Archivos permitidos:**
- **Criterios de aceptación:**
- **Comando de verificación:** `pnpm verify`
- **Modelo sugerido:**
- **Modelo asignado por el orquestador:**
- **Estado:** TODO / IN_PROGRESS / BLOCKED / DONE
