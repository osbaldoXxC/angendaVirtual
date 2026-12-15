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
