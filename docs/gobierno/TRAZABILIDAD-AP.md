# Enrutamiento de casos de aceptación — v2.1

Los 1,228 IDs AP originales se preservan. Nueve expectativas anteriores se precisaron para decisiones posteriores (registro en AUDITORIA-V2) y `AP1216` se alineó en v2.1 a la política de commits lógicos sin límite obligatorio de líneas. Esta matriz cubre sin huecos el catálogo y permite localizar por rango. **Tareas candidatas por tema, no asignación definitiva ni prueba completa ejecutada**; cada AP puede requerir múltiples consumidores y gates. En cada tarea autorizada se trazan los AP pertinentes de su alcance (reutilizando evidencia previa válida mediante auditoría diferencial); `I02` verifica el total aplicable y justifica N/A sin omitir críticos. Toda evidencia sin ejecución registrada permanece `NO EJECUTADO`. Los números de línea son del catálogo histórico; buscar por ID si cambia el archivo.

| Rango AP | Líneas catálogo | Primer y último caso | Fichas candidatas |
|---|---|---|---|
| AP01–AP80 | 9–104 | Asistente autorizado crea cita para propietario / Reusar ETag, push, enlace, borrador o sesión tras revocar | [A04](tareas/A04.md), [A05](tareas/A05.md), [A06](tareas/A06.md), [A07](tareas/A07.md), [W02](tareas/W02.md), [M02](tareas/M02.md), [ML08](tareas/ML08.md) |
| AP81–AP110 | 110–143 | Credenciales correctas sin código / Consumir mismo código de recuperación concurrentemente | [A04](tareas/A04.md), [A06](tareas/A06.md) |
| AP111–AP120 | 144–153 | General y personalizado con instantes diferentes / Reinicio/reintento con fuentes duplicadas | [A06](tareas/A06.md), [A07](tareas/A07.md) |
| AP121–AP130 | 159–168 | Código LOGIN de 8 caracteres alfanuméricos / Intentos de eludir cinco fallos mediante reenvío | [A04](tareas/A04.md) |
| AP131–AP140 | 169–178 | Cita nueva con varios responsables autorizados / Cambio manual de zona o zona ambigua/DST | [A05](tareas/A05.md), [A05-T](tareas/A05-T.md), [A06](tareas/A06.md) |
| AP141–AP150 | 185–194 | Generación masiva de códigos LOGIN / Reenvío desde dos dispositivos | [A04](tareas/A04.md) |
| AP151–AP160 | 195–204 | Intervalo exactamente 1 minuto / Viaje en modo manual | [A05-T](tareas/A05-T.md), [A06](tareas/A06.md) |
| AP161–AP168 | 213–220 | Snapshot cifrado / Modo no verificado | [S01](tareas/S01.md), [S02](tareas/S02.md) |
| AP169–AP179 | 221–231 | Fecha sin hora / Privacidad de serie | [A05-T](tareas/A05-T.md), [A06](tareas/A06.md) |
| AP180–AP184 | 232–236 | Tema automático / Voz sensible | [W01](tareas/W01.md), [M01](tareas/M01.md), [ML10](tareas/ML10.md) |
| AP185–AP214 | 243–278 | Android/iOS / Backup local | [S01](tareas/S01.md), [S02](tareas/S02.md), [ML08](tareas/ML08.md), [ML09](tareas/ML09.md) |
| AP215–AP218 | 279–282 | Editar ocurrencia / Recordatorio sin hora | [A05-T](tareas/A05-T.md), [A06](tareas/A06.md) |
| AP219–AP228 | 290–299 | Aviso 48 h / Conflicto tras revocación o expiración | [S01](tareas/S01.md), [S02](tareas/S02.md) |
| AP229–AP256 | 300–331 | Serie indefinida / Edición de serie con ajuste | [A05-T](tareas/A05-T.md), [A06](tareas/A06.md), [ML05](tareas/ML05.md) |
| AP257–AP276 | 332–355 | Categoría de propietario activo / Asistente cambia categorías de cita existente | [A05](tareas/A05.md), [A06](tareas/A06.md) |
| AP277–AP283 | 356–362 | Dos citas sin fin con inicio igual / Disponibilidad de otro propietario sin vínculo | [A05-T](tareas/A05-T.md), [A04](tareas/A04.md) |
| AP284–AP290 | 363–369 | Búsqueda online por campos aprobados / Cambio de visibilidad o catálogo con caché | [A05](tareas/A05.md), [A07](tareas/A07.md), [S01](tareas/S01.md) |
| AP291–AP338 | 376–429 | Creación TIMED completa / Offline con categoría retirada o dirección presencial ausente | [A05](tareas/A05.md), [A05-T](tareas/A05-T.md), [W01](tareas/W01.md), [M02](tareas/M02.md), [ML05](tareas/ML05.md), [S02](tareas/S02.md) |
| AP339–AP377 | 436–480 | Modalidades admitidas / Búsqueda/caché con nombre reutilizado | [A05](tareas/A05.md), [A05-T](tareas/A05-T.md), [A06](tareas/A06.md), [A07](tareas/A07.md), [W01](tareas/W01.md), [M01](tareas/M01.md), [ML05](tareas/ML05.md) |
| AP378–AP386 | 481–489 | NLU texto sin conexión móvil / Propuesta cancelada o versión obsoleta | [ML08](tareas/ML08.md), [S01](tareas/S01.md), [ML09](tareas/ML09.md) |
| AP387–AP400 | 496–509 | Propietario crea modalidad personalizada / Restaurar cita con modalidad histórica | [A05](tareas/A05.md), [A06](tareas/A06.md) |
| AP401–AP410 | 510–519 | Confirmar propuesta válida por botón / STT EC2 indisponible o saturado | [ML08](tareas/ML08.md), [ML09](tareas/ML09.md), [A06](tareas/A06.md) |
| AP411–AP425 | 526–540 | Audio de exactamente 60 s / Fallo TTS | [ML09](tareas/ML09.md), [ML08](tareas/ML08.md), [ML10](tareas/ML10.md) |
| AP426–AP453 | 541–575 | Dos mutaciones en una orden / Preferencias vocales no disponibles | [ML05](tareas/ML05.md), [ML08](tareas/ML08.md), [ML10](tareas/ML10.md), [A04](tareas/A04.md), [A06](tareas/A06.md), [S02](tareas/S02.md) |
| AP454–AP478 | 576–604 | Cinco sesiones activas / Reutilización de refresh rotado | [A04](tareas/A04.md), [A06](tareas/A06.md), [S01](tareas/S01.md), [S02](tareas/S02.md), [ML08](tareas/ML08.md) |
| AP479–AP482 | 605–608 | Primer uso de voz sin preferencia / Consulta y borrado de historial propio | [ML08](tareas/ML08.md), [ML10](tareas/ML10.md) |
| AP483–AP504 | 613–634 | Contraseña 11 caracteres / Preferencias vocales ausentes | [A04](tareas/A04.md), [ML10](tareas/ML10.md), [S01](tareas/S01.md) |
| AP505–AP602 | 635–748 | Estimación AWS superior a 18 USD/mes / Pendientes conservados | [I01](tareas/I01.md), [I02](tareas/I02.md), [I03](tareas/I03.md), [A02](tareas/A02.md), [A04](tareas/A04.md), [A07](tareas/A07.md), [ML07](tareas/ML07.md) |
| AP603–AP650 | 753–804 | Auditoría 365 días / Pendientes y presupuesto | [I01](tareas/I01.md), [I02](tareas/I02.md), [I03](tareas/I03.md), [A02](tareas/A02.md), [A03](tareas/A03.md), [A04](tareas/A04.md) |
| AP651–AP698 | 809–860 | Node major / Pendientes | [A02](tareas/A02.md), [A03](tareas/A03.md), [A04](tareas/A04.md), [W01](tareas/W01.md), [W02](tareas/W02.md), [M01](tareas/M01.md), [M02](tareas/M02.md), [I01](tareas/I01.md), [I02](tareas/I02.md) |
| AP699–AP746 | 865–916 | Router elegido condicionado / Pendientes | [A02](tareas/A02.md), [W01](tareas/W01.md), [W02](tareas/W02.md), [M01](tareas/M01.md), [M02](tareas/M02.md), [I02](tareas/I02.md) |
| AP747–AP770 | 921–944 | Locale inglés / Pendientes | [A02](tareas/A02.md), [W01](tareas/W01.md), [W02](tareas/W02.md), [M01](tareas/M01.md), [M02](tareas/M02.md), [I02](tareas/I02.md) |
| AP771–AP794 | 949–972 | Benchmark API / Pendientes | [I02](tareas/I02.md), [ML08](tareas/ML08.md), [ML09](tareas/ML09.md), [A07](tareas/A07.md), [W02](tareas/W02.md), [M02](tareas/M02.md) |
| AP795–AP818 | 977–1000 | Capacidad global / Revisión manual móvil | [ML08](tareas/ML08.md), [ML09](tareas/ML09.md), [A07](tareas/A07.md), [I02](tareas/I02.md), [W02](tareas/W02.md), [M02](tareas/M02.md) |
| AP819–AP866 | 1005–1056 | Cuota usuario / Audio limpieza y carga | [ML08](tareas/ML08.md), [ML09](tareas/ML09.md), [A07](tareas/A07.md), [I02](tareas/I02.md) |
| AP867–AP882 | 1061–1076 | WebM Opus / Reintento audio | [ML09](tareas/ML09.md), [ML08](tareas/ML08.md) |
| AP883–AP885 | 1077–1079 | Longitud experimental / Cinco instrucciones | [ML01](tareas/ML01.md), [ML05](tareas/ML05.md), [ML08](tareas/ML08.md) |
| AP886–AP890 | 1080–1084 | Comparación dataset / Gate de construcción | [ML02](tareas/ML02.md) |
| AP891–AP898 | 1089–1096 | Tres candidatos / ONNX | [ML03](tareas/ML03.md), [ML04](tareas/ML04.md), [ML07](tareas/ML07.md) |
| AP899–AP906 | 1097–1104 | Label Studio / Holdout | [ML02](tareas/ML02.md) |
| AP907–AP914 | 1105–1112 | Clase desconocida / Aprobación de umbrales | [ML06](tareas/ML06.md) |
| AP915–AP925 | 1117–1127 | Corpus inicial / Baseline determinista | [ML02](tareas/ML02.md), [ML03](tareas/ML03.md), [ML04](tareas/ML04.md) |
| AP926–AP938 | 1128–1140 | FP32 referencia / Entrega manual | [ML07](tareas/ML07.md), [ML06](tareas/ML06.md), [I01](tareas/I01.md) |
| AP939–AP948 | 1145–1154 | Semillas reproducibles / Cambios al corpus | [ML02](tareas/ML02.md), [ML03](tareas/ML03.md), [ML04](tareas/ML04.md) |
| AP949–AP962 | 1155–1168 | Retención tres releases / Sin automatización de entrenamiento | [ML07](tareas/ML07.md), [ML06](tareas/ML06.md), [I01](tareas/I01.md) |
| AP963–AP968 | 1173–1178 | Piloto de acuerdo / Revisión completa | [ML02](tareas/ML02.md) |
| AP969–AP975 | 1179–1185 | Catálogo pendiente / Ambigüedad múltiple | [ML01](tareas/ML01.md), [ML05](tareas/ML05.md), [ML08](tareas/ML08.md) |
| AP976–AP981 | 1186–1191 | Contexto antes de vencer / Historial no rehidrata | [ML05](tareas/ML05.md), [ML08](tareas/ML08.md) |
| AP982–AP986 | 1192–1196 | RAM mínima / Conmutación y rollback | [ML07](tareas/ML07.md) |
| AP987–AP995 | 1201–1209 | Ventana de contexto / Conversaciones simultáneas | [ML05](tareas/ML05.md), [ML08](tareas/ML08.md) |
| AP996–AP1002 | 1210–1216 | Transcripción clara / Revisión no ocupa worker | [ML09](tareas/ML09.md), [ML08](tareas/ML08.md), [ML05](tareas/ML05.md) |
| AP1003–AP1007 | 1217–1221 | Piloto de 500 / Comparación de herramientas | [ML02](tareas/ML02.md) |
| AP1008–AP1010 | 1222–1224 | Alternativas activación / Bloqueo sin opción aprobada | [ML07](tareas/ML07.md) |
| AP1011–AP1020 | 1229–1238 | Piper candidato / Fallo TTS | [ML10](tareas/ML10.md) |
| AP1021–AP1030 | 1239–1248 | Agrupación historial / Feedback separado | [ML08](tareas/ML08.md) |
| AP1031–AP1034 | 1249–1252 | Comparativa entorno / Autorización entrenamiento | [ML02](tareas/ML02.md), [ML04](tareas/ML04.md) |
| AP1035–AP1044 | 1257–1266 | TTS local candidato / Velocidad y sesión | [ML10](tareas/ML10.md) |
| AP1045–AP1055 | 1267–1277 | Título determinista / Feedback voluntario | [ML08](tareas/ML08.md) |
| AP1056–AP1058 | 1278–1280 | Investigación proveedores / Transferencia y entrenamiento | [ML02](tareas/ML02.md), [ML04](tareas/ML04.md) |
| AP1059–AP1082 | 1285–1308 | Dirección visual / Cierre de UI | [W01](tareas/W01.md), [W02](tareas/W02.md), [M01](tareas/M01.md), [M02](tareas/M02.md), [S01](tareas/S01.md), [ML10](tareas/ML10.md) |
| AP1083–AP1088 | 1313–1318 | Agenda única concurrente / IDOR agenda personal | [A03](tareas/A03.md), [A04](tareas/A04.md), [A05](tareas/A05.md) |
| AP1089–AP1109 | 1319–1339 | Reasignación autorizable / ETag histórico | [A05](tareas/A05.md), [A06](tareas/A06.md), [A07](tareas/A07.md) |
| AP1110–AP1118 | 1340–1348 | Extremos / Privada ocupada | [A05-T](tareas/A05-T.md) |
| AP1119–AP1121 | 1349–1351 | Avisos retirados / Avisos concurrentes | [A06](tareas/A06.md) |
| AP1122–AP1127 | 1352–1357 | Offline solapamiento / Vencimiento y resolución | [S01](tareas/S01.md), [S02](tareas/S02.md) |
| AP1128–AP1145 | 1362–1379 | Recuperación sin pruebas / Autenticadores futuros | [A04](tareas/A04.md) |
| AP1146–AP1157 | 1380–1391 | Admin no propietario / Retenciones distintas | [A04](tareas/A04.md), [A03](tareas/A03.md), [A05](tareas/A05.md), [A06](tareas/A06.md), [I01](tareas/I01.md), [I02](tareas/I02.md) |
| AP1158–AP1160 | 1392–1394 | Historial por mensaje / Historial filtrado | [ML08](tareas/ML08.md) |
| AP1161–AP1166 | 1395–1400 | Logout offline confirmado / Prueba física | [M01](tareas/M01.md), [S01](tareas/S01.md) |
| AP1167–AP1172 | 1401–1406 | Privacidad vocal default / Retiro consentimiento | [ML10](tareas/ML10.md), [M02](tareas/M02.md), [A06](tareas/A06.md) |
| AP1173–AP1208 | 1411–1446 | Presupuesto inclusivo / Dominios pendientes | [I01](tareas/I01.md), [I02](tareas/I02.md), [I03](tareas/I03.md), [A04](tareas/A04.md), [A06](tareas/A06.md) |
| AP1209–AP1217 | 1451–1459 | Repositorio existente / Dependencia incompleta | [A01](tareas/A01.md), [A02](tareas/A02.md), [I03](tareas/I03.md) |
| AP1218–AP1220 | 1460–1462 | Revisores no designados / Sin bloqueo global por ML | [ML02](tareas/ML02.md), [A01](tareas/A01.md) |
| AP1221–AP1228 | 1463–1470 | Fichas de tarea / Producción no autorizada | [A01](tareas/A01.md), [A02](tareas/A02.md), [I02](tareas/I02.md), [I03](tareas/I03.md) |

## Plantilla de evidencia por AP (llenar en tarea real)
| AP | Requisito/ADR | Dueño/consumidores | Gate | Test/comando | SHA/entorno | Estado y evidencia |
|---|---|---|---|---|---|---|
| AP… | … | … | G… | pendiente | pendiente | NO EJECUTADO |

El catálogo es `docs/backend/AUTORIZACIONES-PRUEBAS.md`. Las evidencias siguientes se limitan al alcance indicado.

## AgendaNLU · PR 60 · Experimentos locales

[Comandos, versiones, fallos y resultados](../ml/CICLOS-MARCOS-PR60.md) para ML04–ML07 y el intérprete experimental. Base `4787492`, código `ee0e29e` y `753ed64`, Windows AMD64, Python 3.12.4. PASS se refiere a la comprobación local descrita. Los gates de integración y publicación permanecen abiertos.

| AP | Comprobación | Resultado local |
|---|---|---|
| AP893–AP896, AP917, AP922–AP925 | `frame_cycle`, `frame_evaluation`, `test_frame_cycle` y `test_frame_data` · grupos, cinco semillas, variación y baseline | PASS en desarrollo débil |
| AP898, AP928–AP930, AP933 | `frame_evaluation`, `frame_specialist` y `test_frame_quantization` · huellas y paridad | FAIL del INT8 original del primer promedio, PASS con rango reducido. ARM64 NO EJECUTADO |
| AP909–AP913, AP975 | `test_scope_policy`, `test_text_turn`, `test_experimental_cli` y diagnósticos por rol y riesgo | PASS en rechazos y lotes evaluados. Dos errores de intención en paráfrasis, sin ejecución. Calidad global pendiente |
| AP970, AP976, AP977, AP979 | `test_frame_reply` y `test_frame_dialogue` · aclaración, expiración y sesión | PASS con contexto ficticio. Autorización real NO EJECUTADA |
| AP897, AP927, AP937, AP938 | ARM64, FP16, revisión independiente y entrega | NO EJECUTADO. Modelo sin activar |

## PR 60 · Español coloquial desde 4fbed41

[Comandos, entorno y resultados de ML04–ML07](../ml/COLOQUIAL-PR60.md). Windows AMD64, Python 3.12.4. Código local `d8b4df6`, `d8397d7`, `8a93545`, `f2706c6` y `2de41f9`. Las pruebas locales no cierran los gates de publicación.

| AP | Comprobación | Resultado local |
|---|---|---|
| AP893–AP896, AP917, AP922–AP925 | `colloquial_sweep`, `colloquial_refit`, `colloquial_cycle`, `lexical_cycle` y `title_cycle` | PASS en aislamiento, cinco semillas y trazabilidad. Regresión de calidad histórica con los tres incrementos |
| AP898, AP928–AP930, AP933 | `colloquial_onnx` y evaluaciones de marcos | FP32 PASS. BiGRU con ambas salidas INT8 FAIL. Solo intención INT8 PASS en 139 casos. ARM64 NO EJECUTADO |
| AP909–AP913, AP975 | `test_scope_policy`, `test_colloquial_turns`, `title_evaluation` | PASS en 20 rechazos aislados y 20 mixtos con protección. FAIL en 1 de 7 lotes adicionales por aclaración de disponibilidad |
| AP970, AP976, AP977, AP979 | `test_frame_reply`, `test_frame_dialogue` y `test_title_cycle` | PASS en contexto temporal ficticio, con protección ante revisión y ámbito incorrectos. Sin autorización real |
| AP897, AP927, AP937, AP938 | Evaluación independiente y publicación | NO EJECUTADO. Sin candidato congelado, sin activación |

## PR 60 · Integración ML01–ML10 desde 5edcabe

[Resultados, entorno, decisiones, comandos y bloqueos](../ml/INTEGRAL-PR60.md). Windows 11 AMD64, Python 3.12.4 CPU, Node 22.12.0 local por debajo de la versión objetivo del proyecto, Docker 28.5.1 con emulación ARM64. Registro parcial. Cada PASS se limita al escenario citado.

| AP | Evidencia local y revisión | Resultado |
|---|---|---|
| AP905, AP906, AP917, AP964, AP966–AP969 | `6205fe3`, `7644417`, `0ee73f8`. Huellas de catálogo, grupos, procedencia y BIO | PASS en generación y reproducción de las tres huellas. El propietario aprobó solo el inventario de anotación y entrenamiento. Pendiente revisión selectiva |
| AP893–AP896, AP922–AP925 | Comparación histórica de cinco semillas y CRF de `f344f3a` | PASS en reutilización de checkpoints. FAIL en reproducción binaria del control de creación. Atribución causal pendiente |
| AP907–AP914, AP960 | `1eb6b43` y `0ca7412`. Calibración por operación, rechazo externo, marcos con posiciones exactas | PASS en paneles de rechazo y cálculo de métricas. Soporte limitado a cuatro intenciones en validación. Umbrales y prueba independiente NO EJECUTADOS |
| AP897, AP898, AP926–AP930, AP932, AP933, AP935, AP982–AP986 | `ac3ec77`, `3460bcc`, `ab69828`. Perfiles con procesos separados, Docker emulado, verificación de huellas y planificación de reversión | PASS en paridad de desarrollo. Margen real en coexistencia, ARM64 nativo y conmutación NO EJECUTADOS |
| AP970, AP974–AP981, AP987, AP989–AP994 | `3796076`, `68ee9ea`, `d5ed2fb`, `4ec4152`. Contexto, revisiones, lotes de hasta cinco y aislamiento entre agendas | PASS en los casos locales. La disponibilidad propia produce un candidato semántico, la ruta delegada lo rechaza antes de abrir una transacción. Límites definitivos y fallos distribuidos pendientes |
| AP811, AP819–AP830, AP832–AP840, AP843–AP846, AP850–AP851, AP855–AP859 | `eb9cc92`, `4e6dbf4`, `68ee9ea`. Límites y plazos locales, Lua, pruebas de rotación, reintento acotado y sondeo | PASS en simulaciones y Redis efímero. Sin garantía multiproceso, elección de equidad ni verificación del transporte productivo |
| AP401, AP403–AP407, AP411–AP414, AP479, AP996–AP1002 | `4c30aca`, `5fa8fda`, `1eb6b43`, `b16437f`, `ab69828`. WAV en RAM, edición, descarte, cancelación y voz sintética | PASS en los recorridos locales. Sin ejecución de aprobación real, dispositivos ni ensayo de todas las carreras |
| AP1011–AP1014 | Banco de pruebas Piper con doble de motor | PASS en contrato local. Motor y voz con licencia revisada, calidad y capacidad reales NO EJECUTADOS |
| AP482, AP1021–AP1024, AP1026–AP1030, AP1051, AP1053–AP1055, AP1158–AP1160 | `4e6dbf4`. Historial, vencimiento por mensaje y valoración voluntaria | PASS en componentes aislados. Acceso técnico, purga física y restauración NO EJECUTADOS |
| AP931, AP934, AP937, AP938 | Nube, evaluación congelada y publicación | NO EJECUTADO. Siguen fuera de la entrega local |

### Comprobaciones diferenciales

- En el entorno Python del informe, `python -m unittest test_literal_bio test_integral_panels test_owned_query_paraphrases test_integral_civil test_scope_policy test_instruction_batch test_request_batch test_experimental_cli` dio PASS en 59 casos. `python -m unittest test_catalog_training_approval test_validation_review test_training_clock_revision test_isolated_profile test_clock_comparison test_role_increment` dio PASS en 22. Las huellas de los derivados se comprobaron en memoria. Se conservaron las campañas anteriores de contexto, calibración, STT, registro, turnos y Piper sin sumar suites solapadas.
- Sobre los cambios de `b16437f`, `node_modules/.bin/vitest.cmd run` con los once tests de backend siguientes y `--coverage --coverage.provider=v8` dio 72 PASS y 28 omitidos de integración condicional. Se habilitaron `AGENDA_INTEGRAL_PYTHON_TEST=1`, `AGENDA_INTEGRAL_REAL_STT=1` y `AGENDA_STT_LAB` con el laboratorio aislado. Los nombres bajo `apps/backend/tests` con sufijo `.test.ts` son `ml-local-dispatch`, `nlu-execution-candidate`, `nlu-history`, `nlu-feedback-candidate`, `nlu-local-session`, `voice-local-adapter`, `nlu-text-turn`, `nlu-owned-query-paraphrases`, `nlu-voice-disposal`, `nlu-query-context` y `nlu-integral-python`.
- V8 en los once módulos fuente correspondientes, sustituyendo los tres nombres de pruebas específicas de paráfrasis, descarte y Python por `nlu-owned-day`, `voice-review-session` y `nlu-python-worker`. Suma de numeradores y denominadores del archivo `coverage-summary.json` de esa ejecución. Sentencias 677/748 (90,51 %), funciones 141/150 (94,00 %), ramas 499/602 (82,89 %) y líneas 629/675 (93,19 %). **G05 PARTIAL**. Quedan fuera de esta medición las demás fuentes del alcance, la web y la agregación de integración. Sin porcentaje Python.
- `4ec4152` añade una comprobación optativa real mediante `vitest run apps/backend/tests/nlu-integral-python.test.ts -t "rejects mixed own reads"` con el primer indicador activado. PASS. `python -m unittest test_own_availability` dio 7 PASS. `node --test apps/web/tests/wav-microphone.test.cjs apps/web/tests/job-polling.test.cjs` dio 4 PASS con esbuild 0.28.2 vía NODE_PATH. `tsc -p tsconfig.json --noEmit`, ESLint y Prettier sobre los archivos backend modificados dieron PASS tras aislar formato en `90b4eff`. Compilación de cliente, CI y suite global NO EJECUTADAS.
- Terra implementó los incrementos, sesiones y laboratorios. Luna comprobó contratos, reproducciones y cobertura. Sol 2 corrigió fallos demostrados de rechazo, segmentación, fecha final, disponibilidad, copias de entrada, descarte y emulación. Sin intervención de Astra ni telemetría de tokens por modelo.

### Ampliación de la evidencia de horas

AP895, AP896, AP911, AP912, AP928–AP930, AP970, AP975 y AP998. Candidato local `3b03aa7`, comparaciones `ca6cf39` y optimización `2f7b035`. El recuento pareado registró 71/139 coincidencias de desarrollo sin pérdida de aciertos anteriores. El resultado no establece un umbral de calidad. En el modo optativo de reloj se conservaron las 143 salidas de referencia de coste y las 149 comparaciones con Docker emulado. Comandos Python y Docker en el [informe de integración](../ml/INTEGRAL-PR60.md).

- `AGENDA_CLOCK_BOUNDARY_REAL_TEST=1` con `python -m unittest test_clock_boundary test_clock_challenger test_literal_bio` comprobó 18 casos antes de extraer el adaptador. `python -m unittest test_clock_turn` verificó el rechazo de entradas inválidas, solicitudes externas y artefactos alterados. `test_diagnostic_order` comprobó los tres agregados en procesos con semillas de hashing 1, 2 y 3.
- Luna ejecutó `node_modules/.bin/vitest.cmd run apps/backend/tests/nlu-integral-python.test.ts` con los indicadores anteriores y `AGENDA_CLOCK_PYTHON_TEST=1`. PASS en 10/10 incluyendo voz Vosk, respuestas de contexto, ausencia de entrega parcial y supresión de propuesta al fallar el coordinador. TypeScript PASS para el nuevo selector. Los porcentajes V8 de la campaña anterior no se atribuyen al nuevo código.
- `AGENDA_CLOCK_PROFILE=1` con `python -m unittest discover -s packages/agenda_nlu/tests -p test_clock_optimized.py` dio PASS. La inferencia INT8 comprueba el hash del extractor de reemplazo y su uso exclusivo por el especialista de creación.
- Tras extraer el adaptador, una prueba aún interceptaba el símbolo en su antigua ubicación y falló con `AttributeError`. En `8a10dea` se actualizó la referencia al módulo efectivo. `python -m unittest test_clock_challenger` dio PASS en 2/2.
