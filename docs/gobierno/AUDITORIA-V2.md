# Informe de auditoría y consolidación documental — v2.0

## Alcance y evidencia
Entrada: Agenda_Virtual_Proyecto_v1.53.zip, SHA-256 `40c3ed5d005af55d165d8b4f4fb3ad0c1ffdeb95c0d4615fcd30e154b71e457f`. 139 archivos origen, todos los paths conservados; copia completa byte a byte en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip`. Se inspeccionaron inventario, encabezados y contenido relevante de registros D/P, plan maestro y fichas, AP, skills, contratos especializados y áreas con contradicciones recurrentes. Validación automatizada de estructura, referencias de fichas, DAG, identificadores y contenido histórico. No se inspeccionó el repositorio real (ruta no definida); no ejecución funcional, legal, financiera ni cloud. La revisión semántica es documental y dirigida, no prueba de ausencia de cualquier contradicción. Si aparece otra, aplicar precedencia y bloquear el paso afectado.

## Hallazgos y resolución
| Hallazgo (fuente v1.53) | Resolución en v2.0 |
|---|---|
| AGENTS/README y skills acumulan secciones de muchas versiones; instrucciones repetidas | AGENTS/README y 14 SKILL compactos; índice y cinco módulos vigentes; antecedentes completos en ZIP histórico. |
| D02 «transcripción local» puede confundirse con cliente | Aclarar STT/NLU online EC2; solo TTS local candidato. |
| D12 aún marcaba identidad/estilo pendientes | Confirmado índigo moderno y estilo profesional v1.49; tokens y prototipo pendientes. |
| D16 aún citaba aceptación de riesgo y tamaños de cola como pendientes | Instancia única condicional, RTO 8 h, RPO 1 h y límites cola vigentes; evidencias y mecanismos pendientes. |
| Antecedentes Git main/develop y fetch ambiguos | Prevalece v1.53: develop base, main por entregable, autorización específica también fetch, no direct commits. A01 solo lectura. |
| Categorías D22 vs modalidades D25 pueden confundirse leyendo frase «administración directa» | Categorías por propietario directo/asistente con aprobación; modalidades directas con vínculo. No se modifica AP271–275, AP335–336, AP392; son coherentes con D22. Cambiar cita existente siempre solicitud. |
| AP37/AP60 anteriores no explicitaban nuevas condiciones de restauración y accesos históricos | Precisar sin reactivar asignaciones/acuses/avisos/acceso histórico (v1.50). |
| AP90/AP109 anteriores a recuperación manual y entrega de códigos al registro seguro | Precisar protocolo manual no verificable sin aprobación y emisión inicial (v1.51). |
| AP175/AP202 antigua semántica de DST, rango offline y extremos | Precisar elección explícita, solapamiento zona efectiva (v1.50); no inventar casos residuales. |
| AP415 temporal huérfano podía sugerir disco | Streaming RAM, sin persistir audio, descartar al reinicio (v1.39/v1.41). |
| AP418/AP479 antiguos anclaje historial y privacidad inicial | Cada mensaje 30 días; todos tipos vocales apagados hasta autorización (v1.51). |
| Parámetros ML históricos (70/15/15, 2k/15k, 3 semillas, hiperparámetros, objetivos de precisión; 06-ML/ENTRENAMIENTO) | 5000 y piloto 500, cinco semillas fijadas antes, split/umbrales/selección por evidencia. No convertir ejemplos en requisitos. |
| TTS/Piper, Vosk y t4g.small pueden parecer ya instalados/elegidos | Candidatos sujetos a auditoría y evidencia; no instalación, compra ni compatibilidad garantizada. |
| Retención general de 30 días vs contexto activo y TTL técnicos | 30 días por mensaje/feedback, 30 min contexto, 15 min estado terminal, 5 min propuesta; no renovación cruzada. |
| Recuperación RPO/RTO, presupuesto e impuestos históricos | OP01–09 v1.52: techo inclusivo 18 USD, escrituras ordinarias bloqueadas si RPO no verificable; RTO 8 h objetivo, no ensayo demostrado. |
| P164 describe preparación v2.0 | Estado documental entregado, todos los P1–P164 preservados, auditoría real y remanentes siguen. |
| Los 1228 AP no tenían asignación completa a fichas | Índice exhaustivo de rangos por tema y enlaces por ficha; dueño por caso, criticidad y prueba concreta pendientes de A01/tarea. No declarar trazabilidad ejecutable completa. |

## Validación estructural
- 27 IDs WBS y 27 fichas, 142 subtareas, 8 fases, 13 gates. DAG válido, orden topológico candidato: A01, A02, ML01, A03, ML02, A04, ML03, A05, M01, ML04, I01, A05-T, W01, ML09, A06, ML05, A07, ML06, W02, M02, ML07, S01, ML08, S02, ML10, I02, I03. Dependencias ficha/plan coinciden. No calendario ni duración inventados.
- 14 skills locales conservan name/path y manifiestos externos/lock ejemplo exactos; todas las skills citadas por fichas existen. No se ha verificado descubrimiento real por Codex, versión o proveedor externo.
- AP01–AP1228 consecutivos y únicos; 9 filas precisadas (no renumeradas), textos previos preservados en histórico. Enrutamiento por bloques exhaustivo, sin huecos, candidatos existentes en WBS. Pruebas funcionales NO EJECUTADAS. P1–P164 consecutivas y preservadas; no son todas abiertas.
- AGENTS: 137,928 → 4,889 bytes UTF-8 (96.5% menos bytes); SKILL.md locales total: 600,912 → 15,105 bytes (97.5% menos bytes). No equivale a porcentaje de tokens reales; telemetría no disponible. Referencias completas se conservan en documentación y ZIP histórico. Cargar solo ficha/contrato y AP aplicables.

## Pendientes que condicionan inicio/publicación
A01 real: repo privado nombre/ruta/acceso pendiente; comprobar main/develop y SHA, no crear. A02: auditoría de herramientas, versiones y permisos; ninguna instalación autorizada. ML01 catálogo pendiente y ML02 necesita dos humanos designados, piloto/corpus no construidos. AWS dominios, costos y capacidad reales, recuperación, responsable suplente y revisión de seguridad/jurídica antes de datos reales/productividad. Demás P de detalle permanecen en registro. No hay aprobación productiva. Toda selección material no resuelta se eleva al usuario antes del paso afectado.

## Resultado
Consolidación documental entregada, con remanentes técnicos y de negocio explícitos; no declarar aplicación terminada. Siguiente encargo A01 exclusivamente de lectura, sujeto a identificar repo y autorización; ver `docs/agentes/A01-PROMPT-INICIAL.md`.
