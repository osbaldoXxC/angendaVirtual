# Pendientes por gate — v2.1
Fuente íntegra: `PREGUNTAS.md` (P1–P164). Este índice agrupa, no elimina ni contesta preguntas. Las menciones históricas ya confirmadas se interpretan por decisiones posteriores; toda contradicción material dudosa se eleva agrupada, no se resuelve por inferencia. No pedir nuevamente las elecciones confirmadas.

| Bloque | Impide | Qué verificar o decidir | Momento |
|---|---|---|---|
| Repositorio (P161–162) | Integración/publicación remota | Identidad remota final, protección de ramas, método de merge y autorizaciones de push/merge; repo local y `develop` ya activos | Antes de push/PR/merge remoto |
| Runtimes, dependencias, skills | Nuevas instalaciones o skills externas | Versiones exactas, lockfiles, ARM, licencias, auditoría periódica cada 15 días y críticas; externas solo al usarlas | Antes de instalar nueva dependencia o skill externa |
| G05 cobertura | Cierre integral / gate I02 | V8 backend supera los cuatro umbrales y fixtures del agregador pasan; verificación del alcance al cierre del módulo y agregación Jest/Istanbul real con matriz AP763 en integración | Aplicación progresiva al completar módulos; completo antes de cerrar `I02` |
| Contratos y permisos | Operación afectada en A03–A07 | Implementar los contratos aprobados (incluida contraseña en verify A04); resolver lo aún pendiente de modelo completo A03, retención/restauración/avisos | Antes de operación afectada (sin frenar trabajo independiente) |
| Identidad/privacidad (P149–153) | A04, S01, producción | Protocolo excepcional, evidencias, criptografía, eliminación cuenta, reloj, revisión legal y riesgo del correo | Antes de función afectada; legal antes datos reales |
| UI y compatibilidad | W01–M02 | Auditoría librerías, Android mínimo, iOS mínimo pendiente, Safari real, tokens y accesibilidad | Antes de instalar/afirmar soporte |
| Offline | S01–S02 | Cifrado, keys, revocación, reloj y matriz de operaciones/conflictos | Antes de implementación afectada |
| Catálogo NLU | ML01→ML02 | [Inventario 0.2.0-candidate aprobado para anotación y entrenamiento](../ml/CATALOGO-CANDIDATO-REVISION.md) con 28 intenciones y 38 entidades | Mantener revisión de casos ambiguos y aprobación independiente de producto |
| Revisión del usuario (P163) | ML02 y evaluación independiente | [Supervisión débil trazable para entrenamiento](../vigente/04-ML-VOZ-Y-CONTEXTO.md) y revisión selectiva del propietario de casos ambiguos, críticos o de baja confianza | Antes de resolver esos casos y en la evaluación selectiva tras congelar el candidato |
| Evaluaciones ML | ML02–ML07 | Métricas acuerdo, distribución, split, semillas generadas, arquitectura, calibración, entorno, optimización y registro | Antes de etapa dependiente |
| Voz/cola/contexto | ML05/08/09/10 | Conversaciones simultáneas pendientes, turnos/contexto, Lua/equidad, audio/Vosk/Piper, feedback | Antes de integración afectada |
| Dominios P155 | I01 productivo/I03 | Dominio existente, web, API, remitente Resend: todos pendientes | Antes de configurar DNS/TLS/correo |
| Capacidad/costos P156–157 | I01/I02/I03 | Tarifas, impuestos, ARM, carga, SKU y SLO; autorización pruebas facturables | Antes de comprometer costos |
| Recuperación/operación P158–160 | I01/I02/I03 | WAL/PITR, RPO/RTO, detector independiente, admin/suplente, runbooks, Terraform, rollback | Antes de producción |
| Consolidación P164 | v2.0 / A01 | Índice y archivo histórico entregados; revisar residuales y mapeo ejecutable en A01 | Antes de tarea afectada |

No está autorizado entrenar, generar corpus, instalar dependencias externas sin aprobación, configurar servicios externos ni modificar infraestructura productiva. Los bloqueos de integración o producción no impiden el desarrollo local ficticio independiente ni la ejecución en paralelo de tareas sin dependencia mutua.

**Estado v2.1:** P1–P164 conservadas (mezclan decisiones confirmadas y residuales). Repo local y `develop` están activos con avances parciales en A02/A03/A04; no bloquear trabajo independiente por P163 o dominios. Consultar índice vigente y matriz AP; no inferir cierre de requisitos sin evidencia.
