# Continuidad autónoma

Actualizado el 8 de diciembre de 2026. Este checkpoint describe la rama de respaldo local `codex/respaldo-consolidado-20261208`, en `fe42a0c` (`merge: archivar historial de ramas locales sin integrar`). La rama reúne avances de varios worktrees para preservar y revisar el trabajo. No significa que los módulos estén integrados funcionalmente, cerrados ni listos para publicar. Los worktrees de origen se conservaron intactos.

## Estado reunido en el árbol

- A02: `da1db60`, verificador del monorepo, estado PARTIAL. La evidencia de su rama fuente registra typecheck, lint, formato y 83 pruebas como usuario `node`; una prueba de Windows fue omitida. ARM64 nativo, CI, Docker Scout y una instalación fría sin omitir scripts siguen sin verificar. El build offline sin caché pnpm falló al resolver el registro.
- A04: base de selección de sesión `6453050` y snapshot WIP de gestión/auditoría `2d77e78`. La campaña sintética de ese WIP pasó 18 migraciones y 43 pruebas, pero la revisión de seguridad halló que un fallo al insertar auditoría puede revertir la revocación y dejar vigente la sesión anterior. No activar ni desplegar este estado.
- A05: trabajo consolidado hasta `cb1bf35`. En su rama fuente hay resultados locales dirigidos para historial, corrección de citas y retiro de catálogos. La privatización devuelve 503 cuando falta el adaptador transaccional real de A06. Cobertura y CI del módulo no están acreditados por esta consolidación.
- W01: cliente hasta `017731e` y snapshot WIP de `apps/web/src/style.css` `717a1e3`. La fuente reporta 16 pruebas Vitest, build y ESLint dirigidos, además de pruebas headless con backend ficticio. No hubo verificación conjunta con A04, visibilidad real ni lector de pantalla real. El tema web WIP no tiene revisión ni confirmación registradas.
- ML01: `c6393b9`, decisiones aprobadas registradas y catálogo todavía DRAFT. Las etiquetas `EVENT_CATEGORY`, `EVENT_MODALITY` y `RECURRENCE_SCOPE` son nombres candidatos aprobados.
- ML02: `59bb5e8`, herramientas para validación JSONL, comparación de revisiones y huellas de splits. Su rama fuente registra 22 pruebas ficticias con Python 3.12.4. Esto no demuestra doble revisión humana, consenso, entrenamiento ni evaluación del modelo.
- Configuración de skills: snapshot `f7ef4e`, estado de origen no confirmado.
- Reglas de agente: snapshot `972ab7e`, estado de origen no confirmado.

Los resultados anteriores son evidencia de las ramas fuente y no una campaña ejecutada sobre el árbol combinado `fe42a0c`. En esta rama no se han ejecutado la integración final, typecheck global ni CI. No se creó PR ni se fusionó a `develop`.

## Historial preservado sin aplicar

Las siguientes ramas constan como padres históricos para conservar sus commits, pero sus cambios no se aplicaron al árbol de trabajo de respaldo. Revísalas antes de aprovecharlas; en particular, G05 y la reautenticación A04 requieren revisión técnica y de contrato.

| Rama histórica | Commit preservado | Nota |
|---|---|---|
| `codex/a04-registration-code-primitive` | `ff83fa7` | Código de registro aislado, no integrado funcionalmente. |
| `codex/g05-source-snapshot` | `6ae6a72` | Scripts de snapshot fuente; revisar contrato y seguridad antes de uso. |
| `codex/project-progress-inventory` | `4d8c513` | Inventario de avance, no sustituye la evidencia del árbol actual. |
| `feature/a02-fix-verify-container` | `82c6f24` | Corrección del verificador, no aplicada aquí. |
| `feature/a03-openssl-runtime` | `f8df7cf` | Cambio de runtime OpenSSL, no aplicado aquí. |
| `feature/a04-reauth-http` | `c1d195f` | Reautenticación HTTP, revisar contratos antes de integración. |

## Decisiones registradas

- Recurrencias en horas ambiguas o inexistentes por cambio horario: conservar elección explícita de la persona.
- Una cita sin hora de fin se considera pasada tras concluir su fecha local.
- Un vínculo vigente permite al asistente consultar revisiones compartidas creadas durante ese mismo vínculo.
- Con cinco sesiones activas, tras validar contraseña y código se autoriza mostrar una lista mínima de sesiones propias para elegir cuál cerrar.
- AgendaNLU separa eliminar de cancelar y cambiar horario de cambiar otros datos. Frases con varias instrucciones se representan una por segmento. Se aprobaron BIO internamente y spans Unicode para la aplicación, dejando pendiente selección y evaluación del modelo.
- Ari y Alex fueron designados para el piloto ML02; identidad, independencia y disponibilidad siguen por comprobar.
- Se autorizó diseñar y desarrollar un control durable independiente para contener acceso cuando falle la auditoría de revocación. La implementación y su verificación siguen pendientes.

## Reanudación

Continuar desde `fe42a0c` en esta rama de respaldo. Resolver primero el bloqueo de seguridad A04 descrito en `docs/gobierno/BLOQUEOS-AUTONOMOS.md`; después integrar y verificar A04 con W01 y ejecutar la campaña consolidada que corresponda al árbol combinado. Mantener los módulos como parciales hasta registrar evidencias sobre el commit final. Los archivos de origen permanecen disponibles en sus worktrees y las seis ramas históricas enumeradas arriba.
