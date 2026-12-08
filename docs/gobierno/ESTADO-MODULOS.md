# Estado compacto de módulos

Base documental: `develop` en SHA `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`, último SHA local verificado. Módulos y dependencias: `docs/gobierno/PLAN-MAESTRO.md`. WBS y estado: `docs/gobierno/tareas/<ID>.md`. Este inventario cuenta subtareas WBS, sin declarar su progreso.

El Plan Maestro contiene 27 tareas funcionales y 142 subtareas. Terminadas y pendientes por subtarea constan como **no verificado** salvo evidencia específica trazada en la ficha o evidencia operativa. `PARTIAL` y `BACKLOG` reproducen el estado registrado.

| ID | Módulo | Subtareas WBS | Terminadas | Pendientes | Depende de | Estado documentado |
|---|---|---:|---|---|---|---|
| [A01](tareas/A01.md) | Auditoría inicial | 5 | No verificado | No verificado | — | Estado registrado; cierre de subtareas no verificado |
| [A02](tareas/A02.md) | Fundamentos monorepo | 5 | No verificado | No verificado | A01 | PARTIAL |
| [A03](tareas/A03.md) | Modelo físico y persistencia | 5 | No verificado | No verificado | A01, A02 | PARTIAL |
| [A04](tareas/A04.md) | Identidad y autorización | 5 | No verificado | No verificado | A03 | PARTIAL |
| [A05](tareas/A05.md) | Agenda manual | 5 | No verificado | No verificado | A04 | BACKLOG |
| [A05-T](tareas/A05-T.md) | Temporal y recurrencias | 5 | No verificado | No verificado | A05 | BACKLOG |
| [A06](tareas/A06.md) | Colaboración y avisos | 6 | No verificado | No verificado | A05, A05-T | BACKLOG |
| [A07](tareas/A07.md) | Caché y revalidación | 5 | No verificado | No verificado | A06 | BACKLOG |
| [W01](tareas/W01.md) | Web base | 5 | No verificado | No verificado | A04, A05 | BACKLOG |
| [W02](tareas/W02.md) | Web colaboración | 5 | No verificado | No verificado | W01, A06, A07 | BACKLOG |
| [M01](tareas/M01.md) | Móvil base seguro | 5 | No verificado | No verificado | A04 | BACKLOG |
| [M02](tareas/M02.md) | Móvil agenda | 5 | No verificado | No verificado | M01, A06, A07 | BACKLOG |
| [S01](tareas/S01.md) | Offline cifrado | 5 | No verificado | No verificado | M02, A07 | BACKLOG |
| [S02](tareas/S02.md) | Sincronización offline | 5 | No verificado | No verificado | S01, A06 | BACKLOG |
| [ML01](tareas/ML01.md) | Contrato semántico | 5 | No verificado | No verificado | A01 | BACKLOG |
| [ML02](tareas/ML02.md) | Piloto y corpus | 5 | No verificado | No verificado | ML01 | BACKLOG |
| [ML03](tareas/ML03.md) | Baseline clásico | 5 | No verificado | No verificado | ML02 | BACKLOG |
| [ML04](tareas/ML04.md) | Modelos desde cero | 5 | No verificado | No verificado | ML03 | BACKLOG |
| [ML05](tareas/ML05.md) | Motor temporal y diálogo | 5 | No verificado | No verificado | ML01, A05-T | BACKLOG |
| [ML06](tareas/ML06.md) | Calibración y calidad | 5 | No verificado | No verificado | ML04, ML05 | BACKLOG |
| [ML07](tareas/ML07.md) | Optimización y registro | 5 | No verificado | No verificado | ML06 | BACKLOG |
| [ML08](tareas/ML08.md) | NLU textual | 6 | No verificado | No verificado | ML07, A06, A07 | BACKLOG |
| [ML09](tareas/ML09.md) | STT autoalojado | 5 | No verificado | No verificado | ML01, M01 | BACKLOG |
| [ML10](tareas/ML10.md) | Voz y TTS | 6 | No verificado | No verificado | ML08, ML09 | BACKLOG |
| [I01](tareas/I01.md) | Infraestructura local y diseño AWS | 6 | No verificado | No verificado | A02, A04 | BACKLOG |
| [I02](tareas/I02.md) | Integración y gates | 7 | No verificado | No verificado | I01, W02, M02, S02, ML10 | BACKLOG |
| [I03](tareas/I03.md) | Entrega manual autorizada | 6 | No verificado | No verificado | I02 | BACKLOG |

Los conteos se obtuvieron de identificadores `<ID>.<n>.` en cada ficha. La suma coincide con las 142 subtareas declaradas en el Plan Maestro. No se consultó el histórico.

A04 y A03 constan como `PARTIAL`. A05 depende de A04; sus descendientes siguen la DAG del Plan Maestro. ML01 depende de A01 y puede avanzar en paralelo al cumplir esa dependencia. I01 depende de A02 y A04. El orden restante está sujeto a dependencias y condiciones de sus fichas.
