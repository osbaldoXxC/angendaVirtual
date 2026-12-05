# Pendientes por gate — v1.53
Fuente íntegra: `PREGUNTAS.md` (P1–P164). Este índice agrupa, no elimina ni contesta preguntas. Las menciones históricas ya confirmadas se interpretan por decisiones posteriores; toda contradicción dudosa se eleva, no se resuelve por inferencia. A01 prepara matriz individual de pendientes y asigna responsable. No pedir nuevamente las elecciones confirmadas.

| Bloque | Impide | Qué verificar o decidir | Momento |
|---|---|---|---|
| Repositorio (P161–162) | A01 real/A02 | Identidad exacta, acceso, SHA, develop existente, protección y autorizaciones | Antes de tocar repo |
| Runtimes, dependencias, skills | A02 y módulos consumidores | Versiones exactas, lockfiles, ARM, licencias, auditoría periódica cada 15 días y críticas | Antes de instalar |
| G05 cobertura | A03/A04/I02 | V8 supera los cuatro umbrales; fixtures del agregador pasan. Falta reporte Jest real, sidecar/manifiesto y conexión CI, fuentes cliente y matriz AP763 antes de aprobar el gate | Antes de cerrar tareas/gate I02 |
| Contratos y permisos | A03–A07 | Modelo físico, wire/Zod, idempotencia, constraints y casos temporales, restauración, retención, avisos | Antes de operación afectada |
| Identidad/privacidad (P149–153) | A04, S01, producción | Protocolo excepcional, evidencias, criptografía, eliminación cuenta, reloj, revisión legal y riesgo del correo | Antes de función afectada; legal antes datos reales |
| UI y compatibilidad | W01–M02 | Auditoría librerías, Android mínimo, iOS mínimo pendiente, Safari real, tokens y accesibilidad | Antes de instalar/afirmar soporte |
| Offline | S01–S02 | Cifrado, keys, revocación, reloj y matriz de operaciones/conflictos | Antes de implementación afectada |
| Catálogo NLU | ML01→ML02 | Catálogo intenciones pendiente y entidades aprobadas | Antes de construir piloto |
| Revisores (P163) | ML02 | Dos humanos independientes designados y disponibles; doble revisión 100% | Antes de iniciar piloto |
| Evaluaciones ML | ML02–ML07 | Métricas acuerdo, distribución, split, semillas generadas, arquitectura, calibración, entorno, optimización y registro | Antes de etapa dependiente |
| Voz/cola/contexto | ML05/08/09/10 | Conversaciones simultáneas pendientes, turnos/contexto, Lua/equidad, audio/Vosk/Piper, feedback | Antes de integración afectada |
| Dominios P155 | I01 productivo/I03 | Dominio existente, web, API, remitente Resend: todos pendientes | Antes de configurar DNS/TLS/correo |
| Capacidad/costos P156–157 | I01/I02/I03 | Tarifas, impuestos, ARM, carga, SKU y SLO; autorización pruebas facturables | Antes de comprometer costos |
| Recuperación/operación P158–160 | I01/I02/I03 | WAL/PITR, RPO/RTO, detector independiente, admin/suplente, runbooks, Terraform, rollback | Antes de producción |
| Consolidación P164 | v2.0 / A01 | Índice y archivo histórico entregados; revisar residuales y mapeo ejecutable en A01 | Antes de tarea afectada |

No está autorizado entrenar, generar corpus, instalar dependencias, configurar servicios externos ni modificar infraestructura. Los bloqueos de producción no impiden auditoría o desarrollo local ficticio independiente. A01 depende de identificar el repositorio existente; no solicitar su creación.

**Estado v2.0:** P1–P164 conservadas (mezclan decisiones confirmadas y residuales). Repo y acceso P161 bloquean A01 real; no bloquear trabajo independiente por P163 o dominios. Consultar índice vigente y matriz AP candidata; no inferir cierre de requisitos.
