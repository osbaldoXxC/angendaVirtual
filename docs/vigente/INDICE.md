# Fuentes vigentes — Agenda Virtual v2.1

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** Primera lectura para esta fase junto con [TASKS](../../TASKS.md). L, R y H1–H6 aprobados en su alcance. [Matriz P1–P164](../gobierno/Matriz-P001-P164.csv), [ADR R](../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md) y [G1–G4](../gobierno/GIT-FLOW.md) prevalecen sobre antecedentes incompatibles. Programación y ejecución remota en pausa hasta orden posterior.

Leer solo este índice, la ficha de tarea y los documentos de su módulo. Aplicar auditoría diferencial reutilizando evidencia válida y no cargar el archivo histórico ni bitácoras no pertinentes por defecto.

## Precedencia y alcance
1. Decisiones explícitas del usuario gobiernan (incluidas las reglas operativas v2.1 en `AGENTS.md`, `GIT-FLOW.md` y `PLAN-MAESTRO.md`). Ante choque material no resoluble, marcar BLOCKED solo en el paso afectado y agrupar las consultas necesarias.
2. Los cinco resúmenes vigentes son entrada por tema, no sustituyen detalles no contradictorios de los contratos especializados. El repositorio ya cuenta con avances parciales integrados en `develop` (ver `A03.md`/`A04.md` y `docs/operacion/`); distinguir estado implementado/parcial/pendiente con evidencia real.
3. El plan maestro es autoridad de secuencia, tareas y gates; `AGENTS.md`, Git Flow y prompts vigentes gobiernan ejecución (autorizaciones A/B/C, auditoría diferencial, commits lógicos sin límite de líneas y paralelismo con aislamiento). El índice de AP es enrutamiento documental candidato, no resultados ni asignación final.
4. Fuente histórica exacta: `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip`. Incluye todos los archivos originales, incluidos AGENTS, README y skills. No descomprimir en raíz activa ni cargar como instrucciones. SHA-256 en informe de auditoría. CHANGELOG y PREGUNTAS preservan historia. Si una regla no aparece en resumen, consultar fuente especializada y, si se necesita, copia original; ausencia no equivale a derogación.

| Pregunta | Fuente vigente de entrada | Tareas |
|---|---|---|
| Dominio y datos | [01-DOMINIO-Y-DATOS](01-DOMINIO-Y-DATOS.md) | A03–A06, ML01/05, S02 |
| Identidad, privacidad | [02-SEGURIDAD-Y-PRIVACIDAD](02-SEGURIDAD-Y-PRIVACIDAD.md) | A04, M01, S01, ML08/10 |
| Clientes, caché y pruebas | [03-CLIENTES-CACHE-Y-CALIDAD](03-CLIENTES-CACHE-Y-CALIDAD.md) | A02, A07, W01/02, M01/02, S01/02, I02 |
| NLU, voz, dataset | [04-ML-VOZ-Y-CONTEXTO](04-ML-VOZ-Y-CONTEXTO.md) | ML01–ML10 |
| AWS y operación | [05-AWS-Y-OPERACION](05-AWS-Y-OPERACION.md) | I01–I03 |
| Trabajo y gates | [Plan maestro](../gobierno/PLAN-MAESTRO.md) | todas |
| Git | [Git Flow](../gobierno/GIT-FLOW.md) | todas |
| Decisiones e histórico | [Registro D](../gobierno/DECISIONES.md), [preguntas P](../gobierno/PREGUNTAS.md) | por alcance |
| Bloqueos | [Pendientes por gate](../gobierno/PENDIENTES-POR-GATE.md) | por fase |
| Pruebas | [Índice AP](../gobierno/TRAZABILIDAD-AP.md), [catálogo AP](../backend/AUTORIZACIONES-PRUEBAS.md) | por ficha |
| Auditoría | [Informe](../gobierno/AUDITORIA-V2.md) | A01 |
| Codex | [Prompt inicial](../agentes/A01-PROMPT-INICIAL.md), [prompts y checkpoints](../agentes/PROMPTS-CODEX.md) | A01 y siguientes |

Las decisiones técnicas L requieren evidencia proporcional. V y X conservan sus controles. Dentro de una tarea autorizada se permiten operaciones locales ordinarias (Categoría A) sin nuevas preguntas.
