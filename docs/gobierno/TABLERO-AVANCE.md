# Tablero de avance verificable

Checkpoint: 2026-12-04. Base integrada inspeccionada: develop
`7017e60c5f99b8e023da82fc057bb8c39a4c4d80`. Responsable de coordinación:
Codex principal; inventario independiente: subagente `plan_inventory`.

## Medición y límites

27 fichas y 142 IDs explícitos de subtarea enumerados en
`docs/gobierno/tareas/`. El conteo de propuestas no acredita implementación.
No se encontró un registro consolidado de aceptación individual que permita
establecer numeradores definitivos de tareas VERIFIED o subtareas verificadas.
Porcentajes de cierre: NO ESTABLECIDOS hasta conciliar evidencias por requisito.
Esto no significa que el código existente carezca de progreso.

Fórmulas oficiales solicitadas: tareas VERIFIED / 27 × 100 y subtareas
verificadas / 142 × 100. Avance funcional: NO ESTABLECIDO, falta matriz de pesos
aprobada. Cobertura de fuentes existentes no mide terminación de la aplicación.

## Inventario de tareas

Cada ID enlaza su ficha con criterios/subtareas. La columna ST indica propuestas;
su aceptación individual aún no está establecida. BACKLOG documental se expresa
como NOT_STARTED provisional; no sustituye auditoría de código futura.

| ID | Estado conciliado | ST | Dependencias | Evidencia o bloqueo; próxima acción |
|---|---|---:|---|---|
| [A01](tareas/A01.md) | UNVERIFIED | 5 | — | AUDITORIA-V2 es del ZIP; localizar cierre de auditoría real y entrega aprobada |
| [A02](tareas/A02.md) | PARTIAL | 5 | A01 | A02-ARRANQUE documenta fundamentos; conciliar ficha antigua con evidencia por SHA |
| [A03](tareas/A03.md) | PARTIAL | 5 | A01, A02 | Persistencia/vínculos/restore local; faltan modelo completo, API/AP y G11 |
| [A04](tareas/A04.md) | PARTIAL | 5 | A03 | Primitivas probadas; registro seguro pendiente de ajuste autorizado de cuerpos HTTP |
| [A05](tareas/A05.md) | NOT_STARTED | 5 | A04 | Completar identidad y cerrar contratos de agenda |
| [A05-T](tareas/A05-T.md) | NOT_STARTED | 5 | A05 | Contratos temporales/DST y límites dependientes de A05 |
| [A06](tareas/A06.md) | NOT_STARTED | 6 | A05, A05-T | Contratos de colaboración/avisos y dependencias |
| [A07](tareas/A07.md) | NOT_STARTED | 5 | A06 | Claves/TTL; autorización 200/304 y degradación |
| [W01](tareas/W01.md) | NOT_STARTED | 5 | A04, A05 | Auditar bibliotecas, prototipo y matriz después de dependencias |
| [W02](tareas/W02.md) | NOT_STARTED | 5 | W01, A06, A07 | Dependencias; Playwright/axe/manual pendientes |
| [M01](tareas/M01.md) | NOT_STARTED | 5 | A04 | Compatibilidad y dispositivos por auditar; identidad pendiente |
| [M02](tareas/M02.md) | NOT_STARTED | 5 | M01, A06, A07 | E2E y pruebas físicas pendientes |
| [S01](tareas/S01.md) | NOT_STARTED | 5 | M02, A07 | Cifrado/claves/reloj y pruebas físicas |
| [S02](tareas/S02.md) | NOT_STARTED | 5 | S01, A06 | Contrato sync, conflictos y revalidación |
| [ML01](tareas/ML01.md) | UNVERIFIED | 5 | A01 | Hay catálogo candidato; aprobación de catálogo/entidades y cierre A01 pendientes |
| [ML02](tareas/ML02.md) | NOT_STARTED | 5 | ML01 | Dos revisores humanos independientes pendientes |
| [ML03](tareas/ML03.md) | NOT_STARTED | 5 | ML02 | Corpus/split aprobados y semillas |
| [ML04](tareas/ML04.md) | NOT_STARTED | 5 | ML03 | Baseline y campaña reproducible |
| [ML05](tareas/ML05.md) | NOT_STARTED | 5 | ML01, A05-T | Contratos de temporalidad/contexto y dependencias |
| [ML06](tareas/ML06.md) | NOT_STARTED | 5 | ML04, ML05 | Modelos/diálogo y umbrales evaluados |
| [ML07](tareas/ML07.md) | NOT_STARTED | 5 | ML06 | Compatibilidad/recursos y activación |
| [ML08](tareas/ML08.md) | NOT_STARTED | 6 | ML07, A06, A07 | Coordinación, atomicidad y contexto |
| [ML09](tareas/ML09.md) | NOT_STARTED | 5 | ML01, M01 | Auditoría motor/formatos/buffers/ARM |
| [ML10](tareas/ML10.md) | NOT_STARTED | 6 | ML08, ML09 | TTS, privacidad y E2E |
| [I01](tareas/I01.md) | UNVERIFIED | 6 | A02, A04 | Ensayos locales relacionados; faltan recuperación operativa/costos/permisos |
| [I02](tareas/I02.md) | UNVERIFIED | 7 | I01, W02, M02, S02, ML10 | G05 con progreso separado; gates integrales y dependencias pendientes |
| [I03](tareas/I03.md) | NOT_STARTED | 6 | I02 | Responsables, rollback y autorizaciones de publicación independientes |

Asignación: principal coordina A03/A04 y G05. Subagentes de implementación se
asignan por bloque con propiedad exclusiva; las demás tareas no tienen agente
de implementación activo. No inferir paralelismo de una lista de especialidades.

## Cambios locales que no están integrados

| Rama | SHA de checkpoint | Evidencia y resultado |
|---|---|---|
| codex/a04-http-auth | 11e80a7 | Express/Zod y decisiones; suite base 41 PASS; rutas aún ausentes |
| codex/a03-link-constraint-tests | 20f5d79 | Identidad de vínculo/FK; 47 integraciones PASS |
| codex/a04-session-clock-after-lock | 4e4e80f | AP475/AP476 tras lock; 48 integraciones y 41 base PASS |
| codex/g05-source-snapshot | f2ef395 | Manifiesto SHA/17 fuentes; 43 base PASS; G05 parcial |

Son ramas hermanas desde develop: no atribuir sus cambios ni sus resultados a
otra rama. No se hizo push, PR o merge en estos bloques. CI de estos SHA NO
EJECUTADO; sus resultados son locales. Integración requiere autorización.

## Pendientes inmediatos y siguiente trabajo

- Conciliar cierre A01/A02 por evidencia; no repetir los ensayos ya vigentes.
- A04: autorización específica pendiente entre registro `{email}` y verificación
  `{email,code,password}` (recomendación) o ruta adicional de finalización.
  No activar contraseña elegida por quien inicia reserva no verificada.
- G05: fixtures del agregador existentes; faltan reporte Jest/Istanbul real,
  asociación manifiesto antes/después, conexión CI y matriz crítica AP763.
- Integrar únicamente tras autorización individual. Continuar con tareas
  independientes cuyos contratos y dependencias estén acreditados.

Fuentes: PLAN-MAESTRO, fichas, PENDIENTES-POR-GATE, AUDITORIA-V2,
`docs/operacion/A02-ARRANQUE.md`, A03-EVIDENCIA y evidencias A04/G05. El inventario
no certifica seguridad global, producción, RPO/RTO, presupuesto ni cumplimiento
jurídico. Conservar estados parciales hasta reunir la evidencia requerida.
