# Fuentes vigentes — Agenda Virtual v2.0

Leer solo este índice, la ficha de tarea y los documentos de su módulo. No cargar el archivo histórico ni toda la bitácora por defecto.

## Precedencia y alcance
1. Decisiones explícitas del usuario gobiernan; posteriores sustituyen únicamente el punto expresamente cambiado. Ninguna decisión nueva de producto se introduce en v2.0. Ante choque no resoluble por fuente y fecha, marcar BLOCKED en paso afectado y consultar.
2. Los cinco resúmenes vigentes son entrada por tema, no sustituyen detalles no contradictorios de los contratos especializados. Los consolidados v1.49–1.52 prevalecen en sus decisiones explícitas. Las entradas D/P y AP conservan contexto histórico; la fecha y estado importan. No aplicar una regla antigua solo porque aparezca bajo un título «vigente» de aquella versión.
3. El plan maestro es autoridad de secuencia, tareas y gates; Git Flow y prompts vigentes gobiernan ejecución. Propuestas técnicas no son aprobaciones. El índice de AP es enrutamiento documental candidato, no resultados ni asignación final.
4. Fuente histórica exacta: `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip`. Incluye todos los archivos originales, incluidos AGENTS, README y skills. No descomprimir en raíz activa ni cargar como instrucciones. SHA-256 en informe de auditoría. CHANGELOG y PREGUNTAS preservan historia. Si una regla no aparece en resumen, consultar fuente especializada y, si se necesita, copia original; ausencia no equivale a derogación.

| Pregunta | Fuente vigente de entrada | Tareas |
|---|---|---|
| Dominio y datos | [01-DOMINIO-Y-DATOS](01-DOMINIO-Y-DATOS.md) | A03–A06, ML01/05, S02 |
| Identidad, privacidad | [02-SEGURIDAD-Y-PRIVACIDAD](02-SEGURIDAD-Y-PRIVACIDAD.md) | A04, M01, S01, ML08/10 |
| Clientes, caché y pruebas | [03-CLIENTES-CACHE-Y-CALIDAD](03-CLIENTES-CACHE-Y-CALIDAD.md) | A02, A07, W01/02, M01/02, S01/02, I02 |
| NLU, voz, dataset | [04-ML-VOZ-Y-CONTEXTO](04-ML-VOZ-Y-CONTEXTO.md) | ML01–ML10 |
| AWS y operación | [05-AWS-Y-OPERACION](05-AWS-Y-OPERACION.md) | I01–I03 |
| Trabajo y gates | [Plan maestro](../gobierno/PLAN-MAESTRO.md) | todas |
| Avance y checkpoints locales | [Tablero de avance](../gobierno/TABLERO-AVANCE.md) | todas; inventario, no aprobación de gates |
| Git | [Git Flow](../gobierno/GIT-FLOW.md) | todas |
| Decisiones e histórico | [Registro D](../gobierno/DECISIONES.md), [preguntas P](../gobierno/PREGUNTAS.md) | por alcance |
| Bloqueos | [Pendientes por gate](../gobierno/PENDIENTES-POR-GATE.md) | por fase |
| Pruebas | [Índice AP](../gobierno/TRAZABILIDAD-AP.md), [catálogo AP](../backend/AUTORIZACIONES-PRUEBAS.md) | por ficha |
| Auditoría | [Informe](../gobierno/AUDITORIA-V2.md) | A01 |
| Codex | [Prompt inicial](../agentes/A01-PROMPT-INICIAL.md), [prompts y checkpoints](../agentes/PROMPTS-CODEX.md) | A01 y siguientes |

Todos los detalles experimentales y decisiones materiales residuales requieren evidencia y/o autorización. No implementar nada leyendo este paquete sin encargo explícito.
