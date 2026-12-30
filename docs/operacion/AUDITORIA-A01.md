# Auditoría diferencial A01

## Alcance y base

T-005, fase F00. Se auditó en modo de solo lectura la base de Agenda Virtual. El usuario autorizó expresamente auditar el remoto público y publicar este informe sin datos sensibles. La única salida del ticket es este documento. La inspección cubrió identidad del repositorio, referencias Git, configuración del monorepo y CI, dependencias del plan, contratos seleccionados y trazabilidad AP.

- Remoto auditado: `osbaldoXxC/angendaVirtual`. GitHub devuelve `private: false` y `main` como rama por defecto. La base de trabajo de la Orquesta es `develop`. [Repositorio](https://github.com/osbaldoXxC/angendaVirtual)
- Base funcional verificada: `456e37f3ffc478aa136305ae05b30dbca09c0dde`, integrada por el PR #69. Base del reclamo de T-005: `a336a35b7d05e363c31990c3c2ff01f4e30bceb0`. El diff entre esas bases se limita a `TASKS.md`. [PR #69](https://github.com/osbaldoXxC/angendaVirtual/pull/69)
- El inventario versionado identifica `apps/backend`, `apps/web`, `apps/mobile`, `packages/shared` y `packages/agenda_nlu`. El checkout utilizado para la auditoría se comprobó limpio antes de escribir este informe. [Configuración de workspaces](../../pnpm-workspace.yaml)

## Hallazgos y riesgos

| Área | Hallazgo y evidencia | Recomendación |
| --- | --- | --- |
| Identidad y visibilidad (G01, G07) | A01 y la política histórica describen un repositorio privado. El remoto auditado es público. La autorización recibida cubre este informe sanitizado. | Alinear los documentos de gobierno con el remoto autorizado antes de usar datos reales o entregar a producción. Mantener los informes públicos libres de datos de usuarios, credenciales, rutas personales y registros internos. [Ficha A01](../gobierno/tareas/A01.md) · [Git Flow](../gobierno/GIT-FLOW.md) |
| Base reproducible y CI (G02, G03) | Hay lockfile versionado, matriz de CI Linux/Windows y un script `verify` que ejecuta typecheck, lint y pruebas. El manifiesto del workspace registra las excepciones de compilación de Prisma, sus motores y esbuild. La base aprobó `pnpm verify` en Windows. | Reproducir la instalación congelada y la generación de Prisma en un checkout limpio de A02. Verificar qué pasos son locales y cuáles corresponden a CI. Registrar herramientas, entorno, SHA y salidas. [Manifiesto](../../package.json) · [Workspace](../../pnpm-workspace.yaml) · [Flujo de CI](../../.github/workflows/verify.yml) |
| Límites de acceso y escrituras (G06, G11) | La lectura dirigida encontró comprobaciones de sesión y filtros de propietario en la agenda. La autoridad de RPO conserva el cierre de escrituras ordinarias mientras no exista evidencia durable verificable. La revisión fue de rutas seleccionadas. | Mantener pruebas de aislamiento, revocación y escrituras denegadas en los tickets de sus servicios. Exigir un ensayo de recuperación autorizado antes de afirmar RPO/RTO o habilitar escrituras productivas. [Lecturas de agenda](../../apps/backend/src/owned-agenda-http.ts) · [Autoridad de RPO](../../apps/backend/src/rpo-write-authority.ts) |
| Estado de módulos (G04, G05) | La base y CI están operativos. Las fichas A02, A03 y A04 conservan trabajo parcial. G05 figura parcial en su evidencia y la agregación global sigue en el gate de integración. | Conservar el resultado verde de la suite base como evidencia del SHA. Vincular pruebas críticas y cobertura agregada a los módulos y a I02 antes de declarar gates completos. [Plan maestro](../gobierno/PLAN-MAESTRO.md) · [Evidencia G05](G05-COBERTURA-V8-EVIDENCIA.md) |
| Precedencia del criterio ML (G01, G09) | El índice de pendientes aún menciona revisión del 100 % en ML02. La fuente vigente y la ficha ML02 establecen supervisión débil trazable y revisión selectiva. | Actualizar la referencia documental cuando se autorice. Aplicar el criterio vigente a ML02 y mantener separada la entrega independiente de agenda manual. [Índice de pendientes](../gobierno/PENDIENTES-POR-GATE.md) · [Fuente vigente de ML](../vigente/04-ML-VOZ-Y-CONTEXTO.md) |
| Trazabilidad y estado de cola (G01) | La lectura de dependencias del plan confirmó 27 fichas referenciadas y un grafo sin ciclos. T-006 conserva estado `BLOCKED` y un alcance derivado que requiere autorización explícita. T-031 carece de ruta autorizada para su informe de entrega. | Aprobar y actualizar el estado de cada ticket de forma explícita. Resolver las rutas que siguen pendientes en su ficha antes de reclamar el ticket. [Plan](../gobierno/PLAN-MAESTRO.md) · [Tablero](../../TASKS.md) |

## Evidencia y límites

| Comprobación | Resultado |
| --- | --- |
| `git status --short --branch`, `git rev-parse`, `git ls-tree` y `git diff --name-status` | PASS de inventario. Referencias `main` y `develop` identificadas. La inspección estática respetó el alcance documental. |
| `gh api` para metadatos del repositorio | Observación confirmada: remoto público. La autorización de A01 se limitó a ese remoto y a este informe. |
| Verificación estructural del plan en modo de solo lectura | PASS para existencia de las 27 fichas y ausencia de ciclos en las dependencias declaradas. |
| `pnpm verify` sobre la base funcional | PASS en Windows, Node 24.22.3 y pnpm 11.25.0. Vitest registró 163 pruebas aprobadas y 30 omitidas. Las 5 pruebas web pasaron. Los checks del PR #69 pasaron en Linux y Windows. [CI del PR #69](https://github.com/osbaldoXxC/angendaVirtual/actions/runs/49658075883) |
| Cobertura global, auditoría exhaustiva de seguridad, acceso a producción, revisión jurídica, ensayos RPO/RTO y verificación en la segunda máquina | NO EJECUTADO en A01. G05, G06 y G07 conservan sus requisitos de evidencia propios. |

### AP y seguimiento

- **AP1209–AP1212:** identidad, alcance de solo lectura, existencia de la base y SHA documentados. La variante de rama ausente de AP1211 quedó **NO EJECUTADA**.
- **AP1213–AP1217:** controles de autorización y dependencias contrastados con el flujo y el tablero. No se ensayaron escenarios negativos ni promoción a `main`.
- **AP1218–AP1220:** criterio vigente y no bloqueo de agenda manual contrastados documentalmente. Revisión del corpus y evaluación independiente **NO EJECUTADAS**.
- **AP1221–AP1228:** estructura del plan, referencias, grafo y checkpoint registrados. Agregación global, comprobación exhaustiva del histórico y validación productiva **NO EJECUTADAS**. [Índice AP](../gobierno/TRAZABILIDAD-AP.md) · [Catálogo AP](../backend/AUTORIZACIONES-PRUEBAS.md)

## Alcance propuesto para A02

Revisar manifiesto, workspaces, lockfile, configuración de TypeScript y lint, Docker local y el flujo de CI. Reproducir la base con las versiones fijadas, instalación congelada y generación explícita de Prisma. Ejecutar `pnpm verify`, `pnpm format:check` y la verificación de contenedor cuando el entorno autorizado esté disponible. El primer cambio lógico debe limitarse a la discrepancia reproducida, con su prueba y evidencia. Evaluar ARM real únicamente como validación de compatibilidad de su propio alcance. Los ajustes de dependencias, permisos o infraestructura requieren la autorización correspondiente. [Ficha A02](../gobierno/tareas/A02.md) · [Evidencia de arranque](A02-ARRANQUE.md)

Checkpoint: T-005, base auditada `a336a35b7d05e363c31990c3c2ff01f4e30bceb0`, salida documental `docs/operacion/AUDITORIA-A01.md`, sin cambios de contrato ni de aplicación. El siguiente paso es confirmar el alcance editado y reactivar T-006 en el tablero conforme a sus condiciones.
