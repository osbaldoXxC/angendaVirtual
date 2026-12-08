# Continuidad autónoma

Actualizado el 8 de diciembre de 2026. Este checkpoint describe la rama de respaldo local `codex/respaldo-consolidado-20261208`, árbol `03fbd589edbefa9c49063e3362edd075c40a0c4b`. El snapshot `1a86ef069777cd3046cbf1dc9d4d10729cd1bd41` se agregará como padre histórico sin aplicar su árbol. La rama reúne avances de varios worktrees para preservar y revisar el trabajo. No significa que los módulos estén integrados funcionalmente, cerrados ni listos para publicar. Los worktrees de origen se conservaron intactos.

## Estado reunido en el árbol

- A02: `da1db60`, verificador del monorepo, estado PARTIAL. La evidencia de su rama fuente registra typecheck, lint, formato y 83 pruebas como usuario `node`; una prueba de Windows fue omitida. ARM64 nativo, CI, Docker Scout y una instalación fría sin omitir scripts siguen sin verificar. El build offline sin caché pnpm falló al resolver el registro.
- A04: base de selección de sesión `6453050`, snapshot WIP de gestión/auditoría `2d77e78` y snapshot histórico `919b7ab274fb1c7f02a45214b2f96575478132c5`, destinado a agregarse como padre histórico sin aplicar su árbol. En la rama fuente, la reconciliación por lote gestiona otras sesiones cuando falla una; se reportaron 19 migraciones y 35 pruebas en ocho suites con PostgreSQL 18.7 sintético, más typecheck y ESLint dirigidos en PASS. Una primitiva aislada de diario externo prueba ID estable y reintentos: Linux 6 PASS/1 omitida y Windows 1 PASS/6 omitidas, con Node 24.22.3. La idempotencia solo se sostiene si el consumidor conserva el ID y los campos; falta deduplicación durable posterior al acuse, coordinación PostgreSQL que abarque ambos commits, interbloqueo global prearmado, supervisor y pruebas productivas. Hay una precondición TOCTOU: los ancestros deben permanecer inmutables. Todo resultado citado pertenece a la rama fuente, no a este respaldo. No se afirma seguridad ni cierre; la autoridad durable de contención aún no está demostrada.
- A04 · Coordinador experimental de cierres: snapshot histórico `1a86ef069777cd3046cbf1dc9d4d10729cd1bd41`, que se agregará como padre sin aplicar su árbol. La descripción de la rama fuente informa un coordinador que conserva un PostgreSQL advisory lock transaccional a través del escaneo, autorización, publicación y commit/rollback. Allí se reportan 4/4 pruebas con PostgreSQL 18.7 en Linux, incluida una respuesta perdida simulada (no una caída de red), y pruebas de semántica de ack `indeterminate`: 7 PASS/1 omitida en Linux. Son resultados de la rama fuente; no se ejecutaron en este respaldo. Revisión preliminar: no hay reconciliación ni acuse que cierre el ciclo y la intención sigue pendiente incluso tras éxito; faltan rutas, deduplicación durable, interbloqueo prearmado y revalidación de todas las fronteras. La revisión independiente no encontró fallo demostrado del lock en el escenario ensayado, pero no acredita identidad efectiva de DB/epoch, autenticación real ni concurrencia multiproceso. Hay conteos distintos de pruebas de ack (seis en evidencia anterior y siete en la posterior); no deben combinarse hasta verificar versión/fecha. Mantener experimental e incompleto; no inferir garantía general, seguridad ni cierre.
- A05: trabajo consolidado hasta `cb1bf35`. En su rama fuente hay resultados locales dirigidos para historial, corrección de citas y retiro de catálogos. La privatización devuelve 503 cuando falta el adaptador transaccional real de A06. Cobertura y CI del módulo no están acreditados por esta consolidación.
- W01: cliente hasta `017731e` y snapshot WIP de `apps/web/src/main.jsx`, `apps/web/src/style.css` y `apps/web/src/theme.css` (`717a1e3`); los tres archivos coinciden con la fuente. Sol reportó una comprobación dirigida con Chrome 158.0.8127.108 headless, Vite y un Tab real: seis combinaciones de tema automático/claro/oscuro y preferencia del sistema; foco de inputs y botón de 3 px, con contraste 8.87:1 en oscuro y 5.88:1 en claro; select de cabecera con 7.47:1 y 6.29:1. Evidencia limitada a Chrome y pantalla de acceso, relacionada con AP180, AP181 y AP1064; no acredita WCAG completa, otros navegadores, ni cierre de W01. La sospecha inicial de especificidad CSS fue descartada. A04 conserva los límites de verificación descritos arriba; no afirmar seguridad ni cierre. No hubo verificación conjunta con A04 ni lector de pantalla real.
- ML01: `c6393b9`, decisiones aprobadas registradas y catálogo todavía DRAFT. Las etiquetas `EVENT_CATEGORY`, `EVENT_MODALITY` y `RECURRENCE_SCOPE` son nombres candidatos aprobados.
- ML02: `59bb5e8`, herramientas para validación JSONL, comparación de revisiones y huellas de splits. Su rama fuente registra 22 pruebas ficticias con Python 3.12.4. Esto no demuestra doble revisión humana, consenso, entrenamiento ni evaluación del modelo.
- Configuración de skills: snapshot `f7ef4e`, estado de origen no confirmado.
- Reglas de agente: snapshot `972ab7e`, estado de origen no confirmado.

Los resultados anteriores son evidencia de las ramas fuente y no una campaña ejecutada sobre el árbol de respaldo actual. En esta rama no se han ejecutado la integración final, typecheck global ni CI. No se creó PR ni se fusionó a `develop`.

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
| Snapshot histórico A04 | `919b7ab274fb1c7f02a45214b2f96575478132c5` | Se agregará como padre sin aplicar sus cambios al árbol. |
| Snapshot experimental A04 | `1a86ef069777cd3046cbf1dc9d4d10729cd1bd41` | Coordinador de cierres; se agregará como padre sin aplicar sus cambios al árbol. Evidencia de origen y revisión preliminar, no verificación del respaldo. |

## Decisiones registradas

- Recurrencias en horas ambiguas o inexistentes por cambio horario: conservar elección explícita de la persona.
- Una cita sin hora de fin se considera pasada tras concluir su fecha local.
- Un vínculo vigente permite al asistente consultar revisiones compartidas creadas durante ese mismo vínculo.
- Con cinco sesiones activas, tras validar contraseña y código se autoriza mostrar una lista mínima de sesiones propias para elegir cuál cerrar.
- AgendaNLU separa eliminar de cancelar y cambiar horario de cambiar otros datos. Frases con varias instrucciones se representan una por segmento. Se aprobaron BIO internamente y spans Unicode para la aplicación, dejando pendiente selección y evaluación del modelo.
- Ari y Alex fueron designados para el piloto ML02; identidad, independencia y disponibilidad siguen por comprobar.
- Se autorizó diseñar y desarrollar un control durable independiente para contener acceso cuando falle la auditoría de revocación. La implementación y su verificación siguen pendientes.

## Reanudación

Continuar desde el árbol `03fbd589edbefa9c49063e3362edd075c40a0c4b` en esta rama de respaldo. Confirmar la preservación histórica de `919b7ab274fb1c7f02a45214b2f96575478132c5` y `1a86ef069777cd3046cbf1dc9d4d10729cd1bd41` como padres sin aplicar sus árboles; resolver los bloqueos de diario externo, coordinador experimental y autoridad durable descritos en `docs/gobierno/BLOQUEOS-AUTONOMOS.md`. Después integrar y verificar A04 con W01 y ejecutar la campaña consolidada que corresponda al árbol combinado. Mantener los módulos como parciales hasta registrar evidencias sobre el commit final. Los resultados resumidos para la nueva primitiva son solo de la rama fuente; los worktrees de origen permanecen disponibles.
