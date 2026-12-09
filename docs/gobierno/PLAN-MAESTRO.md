# Plan maestro de desarrollo — v2.1
**Plan documental y mapa operativo.** Preserva las 27 tareas, 142 subtareas, IDs AP, arquitectura aprobada y reglas de dominio. Es la referencia de orden/dependencias; no cambia alcance de producto ni equivale a fechas comprometidas. El repositorio privado ya existe con `develop` y avances parciales integrados (ver fichas `A03.md`/`A04.md` y evidencias en `docs/operacion/`), manteniendo sin cierre definitivo las tareas con evidencia parcial o pendiente.

### Reglas de organización vigentes (actualización v2.1 sobre v1.53)
- Repositorio privado **existente** y `develop` verificada con avances integrados. Preservar cambios ajenos y comprobar estado Git diferencial antes de abrir nueva rama.
- Integración en `develop` por módulo funcional verificado mediante un PR único y merge expresamente autorizado, con las excepciones parciales documentadas en Git Flow; promoción de entregables verificados a `main` mediante autorización independiente. Las features parten de un SHA limpio y verificado de `develop` que incluya dependencias integradas. Si falta `develop`, hay divergencia o dependencia aún no integrada, detener el paso y pedir decisión/autorización. Fast-forward de ramas locales solo si seguro y autorizado, sin modificar historial ajeno. Sin commits directos en `main` ni `develop`. Push normal, PR único y merge a `develop` están autorizados para módulos completos que cumplan los controles; rebase, tag, release, promoción a `main` y despliegue requieren autorización específica. **Política de commits:** cada commit debe representar un cambio lógico, coherente, verificable y revisable, sin límite obligatorio de líneas (sustituye al límite histórico de 200 líneas). Integración no autoriza publicación ni producción.
- Revisores designados por el usuario para ML02: Ari y Alex. Antes de iniciar el piloto, comprobar identidad, disponibilidad y que puedan realizar revisiones humanas independientes. Doble revisión del 100% del piloto de 500 y corpus inicial de 5,000; consenso documentado. No sustituir revisores por IA, no usar datos privados, no generar piloto ni entrenar sin autorización. No bloquea agenda manual.
- Plan maestro canónico de ejecución: `docs/gobierno/PLAN-MAESTRO.md`; antecedentes y requisitos de dominio conservados. Las fichas documentan alcance y criterios, no equivalen a issues creadas ni a autorización implícita de otras tareas. Los pendientes siguen en `docs/gobierno/PREGUNTAS.md`; solo bloquear subtareas o módulos afectados.
- **Autorizaciones (A/B/C), auditoría diferencial y paralelismo:** dentro de una tarea autorizada se ejecutan sin nuevas preguntas las operaciones locales ordinarias (Categoría A) y decisiones técnicas definidas por arquitectura/pruebas (Categoría B); operaciones sensibles (Categoría C) mantienen aprobación explícita. Se aplica auditoría diferencial reutilizando evidencia vigente y se permite ejecución paralela de tareas/subtareas independientes con aislamiento de archivos y contratos.

## Fases y prioridades
F00 auditoría; F01 fundamentos; F02 backend e identidad; F03 agenda/colaboración; F04 clientes/offline; F05 ML/voz; F06 integración/operación; F07 publicación autorizada. P0 bloqueante para su camino; P1 funcionalidad; P2 optimización/investigación (si es prerrequisito, sigue bloqueando su descendiente). No fijar sprints ni fechas sin capacidad medida.

## WBS operativa (DAG)
| ID | Fase | Prioridad | Depende de | Trabajo | Criterio de aceptación de salida |
|---|---|---|---|---|---|
| [A01](tareas/A01.md) | F00 | P0 | — | Auditoría inicial | Ruta y base SHA verificadas, inventario sin modificaciones, discrepancias y preguntas clasificadas, aprobación de alcance posterior |
| [A02](tareas/A02.md) | F01 | P0 | A01 | Fundamentos monorepo | Entorno limpio reproducible y scripts documentados, typecheck/lint/tests aprobados, CI sin deploy ni secretos |
| [A03](tareas/A03.md) | F02 | P0 | A01, A02 | Modelo físico y persistencia | Agenda única por propietario, referencias y aislamiento comprobados, migración y restauración ensayadas sin datos reales |
| [A04](tareas/A04.md) | F02 | P0 | A03 | Identidad y autorización | Pruebas de aislamiento multiowner, revocación, single-flight, recuperación segura y límites OTP; ningún acceso sin autorización |
| [A05](tareas/A05.md) | F03 | P0 | A04 | Agenda manual | CRUD autorizado, restauración sin reactivar asignaciones/avisos, búsqueda aislada, correcciones históricas auditadas |
| [A05-T](tareas/A05-T.md) | F03 | P1 | A05 | Temporal y recurrencias | Extremos inclusivo/exclusivo, DST explícito, día completo ocupado por defecto, conteo y preservación de ocurrencias pasadas |
| [A06](tareas/A06.md) | F03 | P0 | A05, A05-T | Colaboración y avisos | Asistente no muta cita existente sin dueño original, carreras no duplican, acuses por versión, avisos revocados no se envían |
| [A07](tareas/A07.md) | F03 | P1 | A06 | Caché y revalidación | 200/304 autorizados, permisos revocados nunca leídos de caché, fallo Redis no omite seguridad |
| [W01](tareas/W01.md) | F04 | P1 | A04, A05 | Web base | React/Vite, es-MX/en-US, navegación accesible, RAM sin localStorage, formularios validados |
| [W02](tareas/W02.md) | F04 | P1 | W01, A06, A07 | Web colaboración | Playwright/axe-core, WCAG 2.2 AA manual, permisos y estados accesibles; navegadores reales según alcance |
| [M01](tareas/M01.md) | F04 | P1 | A04 | Móvil base seguro | Sesiones y cambios de estado seguros en dispositivos físicos, sin credenciales inseguras |
| [M02](tareas/M02.md) | F04 | P1 | M01, A06, A07 | Móvil agenda | Maestro y pruebas físicas, TalkBack/VoiceOver, consentimiento y permisos |
| [S01](tareas/S01.md) | F04 | P1 | M02, A07 | Offline cifrado | Sin acceso vencido, sin persistencia web, datos/claves purgados y aislamiento probado |
| [S02](tareas/S02.md) | F04 | P1 | S01, A06 | Sincronización offline | Sin overwrites ni bypass, borradores autorizados hasta resolución/vencimiento, recuperación y revocación probadas |
| [ML01](tareas/ML01.md) | F05 | P0 | A01 | Contrato semántico | Catálogo intenciones/entidades aprobado y contrato sin ejecución directa, especificación versionada |
| [ML02](tareas/ML02.md) | F05 | P0 | ML01 | Piloto y corpus | 100% doble revisión humana, sin discrepancias abiertas, datos ficticios, conjunto de evaluación separado y versionado |
| [ML03](tareas/ML03.md) | F05 | P1 | ML02 | Baseline clásico | Mismo split y evidencia comparable; cinco semillas fijadas antes de campaña, media y variabilidad registradas |
| [ML04](tareas/ML04.md) | F05 | P1 | ML03 | Modelos desde cero | Pesos/tokenizadores desde cero, cinco semillas, reproducibilidad y benchmarking con mismos datos |
| [ML05](tareas/ML05.md) | F05 | P1 | ML01, A05-T | Motor temporal y diálogo | No inventar fechas/citas, autorización de alternativas y separación por cuenta/sesión/ámbito |
| [ML06](tareas/ML06.md) | F05 | P1 | ML04, ML05 | Calibración y calidad | Rechazo seguro, no contaminación, informe por intención/entidad/operación/riesgo sin umbrales inventados |
| [ML07](tareas/ML07.md) | F05 | P2 | ML06 | Optimización y registro | Candidato seleccionado con evidencia, S3 privado sujeto a presupuesto, últimas tres versiones y activo/rollback protegidos, reserva RAM 20% |
| [ML08](tareas/ML08.md) | F05 | P1 | ML07, A06, A07 | NLU textual | Espera y ejecución 60 s independientes, reintento dentro plazo, estados 15 min, historial privado 30 días por mensaje, no bypass |
| [ML09](tareas/ML09.md) | F05 | P1 | ML01, M01 | STT autoalojado | Máximo 60 s/10 MB, audio no persistido, eliminación inmediata, incertidumbre requiere aclaración y cancelación segura |
| [ML10](tareas/ML10.md) | F05 | P1 | ML08, ML09 | Voz y TTS | Flujo E2E sin acceso indebido, voz automática solo entrada voz, permisos por tipo, alternativa textual |
| [I01](tareas/I01.md) | F06 | P0 | A02, A04 | Infraestructura local y diseño AWS | Diseño reproducible, staging aislado, presupuesto <=18 USD incl impuestos/pruebas, RPO/RTO ensayables; sin apply no autorizado |
| [I02](tareas/I02.md) | F06 | P0 | I01, W02, M02, S02, ML10 | Integración y gates | Todos críticos PASS, cada cobertura >=80%, sin altos/críticos, RPO<=1h RTO<=8h demostrados, evidencia completa |
| [I03](tareas/I03.md) | F07 | P0 | I02 | Entrega manual autorizada | Autorizaciones independientes, SHA/digest y rollback comprobados, admin/suplente designados, gates productivos antes de publicación |

## Entregables e integración
- E1 (A01–A04): base e identidad verificadas. E2 (A05/A05-T/A06/A07): agenda manual segura y colaboración. E3 (W01/W02/M01/M02/S01/S02): clientes y offline. E4 (ML01–ML10): asistente evaluado. E5 (I01/I02/I03): operación y publicación. Agrupación de planificación, no fusiones ni fechas aprobadas. Promoción a main solo por entregable con autorización explícita y gates aplicables. Rama develop no debe recibir cambios directos. No presumir que las integraciones se han realizado.
- ML01 e investigación I01 pueden comenzar cuando sus propias dependencias estén cumplidas; no requieren esperar toda UI. Ejecución paralela solo con alcance independiente, worktrees/bases separados autorizados y sin cambiar contratos compartidos sin coordinación. No paralelizar operaciones NLU/STT productivas (límite 1 global).
- Dependencias duras: verificar SHA/contratos y estado integrado, no solo que una tarea figure terminada. Dividir subtarea bloqueada de trabajo independiente solo con alcance explícito; no cerrar tarea completa si falta subtarea crítica.

## Gates (aplicabilidad por ficha; todos los aplicables acumulativos antes de producción)
| Gate | Área | Criterio |
|---|---|---|
| G01 | Alcance | Dependencias, alcance y decisiones afectadas aprobados; autorización explícita para trabajo. |
| G02 | Arquitectura | Contratos, frontera de módulos, ADR y versiones auditadas; sin desvíos. |
| G03 | Código | Lint, typecheck y calidad del código aplicable; A01 documental no tiene código a ejecutar. |
| G04 | Pruebas | Todos los escenarios críticos aplicables PASS; ningún omitido/no ejecutado cuenta como aprobado. |
| G05 | Cobertura | Global JS/TS >=80% en líneas, funciones, ramas y sentencias separadas (aplicación progresiva por etapas: verificación del alcance al cierre de cada módulo y agregación V8/Istanbul verificada en integración `I02`/publicación, sin duplicar fuentes ni falsificar cierres). E2E y ML separados. |
| G06 | Seguridad | Sin vulnerabilidades reales altas/críticas para publicación, falsos positivos justificados; Zero Trust, anti-IDOR y secretos. |
| G07 | Privacidad | Datos ficticios, minimización, auditoría, revisión jurídica antes de datos reales, ningún acceso no permitido. |
| G08 | Accesibilidad | WCAG 2.2 AA, axe-core/Playwright, pruebas manuales web y móvil físicas. |
| G09 | ML | Dataset aprobado, doble revisión, cinco semillas, métricas/umbrales aprobados y rechazo seguro. |
| G10 | Rendimiento | k6, benchmarking por operación, recursos y compatibilidad ARM; no inventar objetivos. |
| G11 | Recuperación | RPO <=1 h, RTO <=8 h agenda manual segura, restauración aislada y reconciliación. |
| G12 | Presupuesto | AWS <=18 USD/mes con impuestos y pruebas temporales; terceros separados previa aprobación. |
| G13 | Publicación | Autorización individual por acción, integración autorizada, rollback y evidencia; CI solo pruebas. |

## Definition of Ready / Done, gates por etapa y estados
La metodología actual usa estos estados operativos: `PENDIENTE` (sin iniciar), `EN_IMPLEMENTACION` (programación activa), `IMPLEMENTADO_PARCIAL` (avance incompleto), `IMPLEMENTADO_SIN_VALIDAR` (implementación terminada sin campaña posterior), `BLOQUEADO` (dependencia, decisión o autorización faltante) y `VALIDADO` (solo tras validación posterior con evidencia). Estados históricos `BACKLOG`, `BLOCKED`, `READY`, `IN_PROGRESS`, `PARTIAL`, `VERIFIED`, `PUBLICATION_PENDING` y `COMPLETED` permanecen como anotaciones históricas; no convertirlos retroactivamente ni inferir equivalencia de validación. Durante implementación está prohibido crear o ejecutar pruebas y ejecutar lint, `format:check`, typecheck o build para verificar. Registrar esos controles como pendientes y ejecutarlos en la validación posterior consolidada. Después de implementar se ejecutan pruebas, seguridad, regresión, cobertura y AP aplicables en campaña consolidada. Los gates de integración y publicación se conservan. La evidencia debe incluir SHA, base, herramienta/versión, comando, entorno, salida, AP/riesgos, fecha y responsable, reutilizable mediante auditoría diferencial mientras no cambien los insumos relevantes. Guardar datos mínimos sanitizados.

Se mantienen dos indicadores independientes: porcentaje de implementación y porcentaje de validación. Ambos figuran **NO DETERMINADO** hasta contar con un inventario trazable y denominadores verificables para la versión correspondiente; no se infieren porcentajes a partir de commits ni de evidencia histórica.

## Skills, Git y ahorro de tokens
Cada ficha incluye las tres skills permanentes (`scope-guard`, `context-efficiency`, `git-flow-atomic`) y extras por riesgo; los subagentes cargan únicamente las skills relevantes a su subtarea. Las seis externas del manifiesto permanecen candidatas no instaladas y se auditan solo cuando vayan a utilizarse. Cargar índice, ficha, contratos/rangos y pruebas pertinentes; evitar recargar historial no pertinente. Conservar checkpoint breve (ID, base, rama, SHA, archivos, contratos/ADR, comandos/resultados, bloqueos y siguiente paso autorizado); invalidar diferencialmente al cambiar SHA, dependencias, contratos o permisos. Medir ahorro solo si hay telemetría real. Consultar `docs/agentes/EFICIENCIA-TOKENS.md`, `docs/gobierno/GIT-FLOW.md` y `docs/agentes/PROMPTS-CODEX.md`.

## Trazabilidad y pendientes
Consultar `docs/vigente/INDICE.md` y `docs/gobierno/TRAZABILIDAD-AP.md` (enrutamiento candidato completo por bloques, asignación ejecutable aún pendiente).
Conservar íntegros requisitos, IDs históricos de pruebas y preguntas. `PENDIENTES-POR-GATE.md` contiene clasificación de bloqueos; no cierra casos anteriores. A01 deberá identificar para cada AP dueño principal, consumidores y gate; antes de cada tarea, llenar matriz AP -> test/comando -> evidencia; I02 contrasta todos los casos aplicables y justifica no aplicabilidad sin excluir casos críticos. No se presume mapeo individual completo hasta auditoría real.
