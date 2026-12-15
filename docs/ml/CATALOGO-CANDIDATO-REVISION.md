# ML01 — Borrador para revisión: catálogo semántico

## Decisión vigente del propietario

El propietario aprobó explícitamente el inventario concreto `semantic_catalog.json` versión `0.2.0-candidate` (28 intenciones y 38 entidades) **exclusivamente para anotación y entrenamiento**. La [decisión registrada](DECISION-CATALOGO-ANOTACION-ENTRENAMIENTO.json) fija su SHA-256 canónico y la comprobación automatizada verifica versión, inventario y huella. El archivo de catálogo conserva su estado `candidate`.

Esta decisión no resuelve `CHANGE` frente a `EVENT_TITLE`, ni aprueba umbrales, catálogo de producto, pesos o publicación. Los apartados siguientes son antecedentes y pendientes anteriores; sus afirmaciones de falta de aprobación se leen sujetas a esta decisión limitada.

> Decisión vigente ML01–ML10: se autoriza supervisión débil trazable para entrenamiento automático; registrar origen, versión y método de cada etiqueta y nunca presentarla como revisión humana. El propietario revisa casos ambiguos, críticos o de baja confianza y una evaluación independiente selectiva. Mantener control de calidad y seguridad, separación por grupos entre train/validación/test y holdout, calibración solo con validación y ninguna publicación ni despliegue automático. Esta decisión sustituye los requisitos anteriores de revisión humana de cada frase y consenso.


Estado: CANDIDATO, NO APROBADO. Documento de preparación; no constituye contrato implementado, autorización de catálogo de producto, corpus, entrenamiento ni evidencia de pruebas. No se agregan funciones ni etiquetas por inferencia. A01 es dependencia pendiente de verificación completa.

Base consultada: SHA de trabajo e26a84e121b3b56f92b55b2c240da450f6be60ea; SHA-256 de CONTRATO-SEMANTICO.md 2665C4DC0D84C94A8E1F284687F10F1EDFB82171B00825D2AA6E4175F9B1CE85; 06-ML.md 4E9DEB5CBC7787FDEBA61665C4F41F8A8CAF366C8F38A8D97E97550C54B9D9EA; 04-ML-VOZ-Y-CONTEXTO.md FB600D5EC19057885A9B4AEEA536599813A8C8B71963789E328177EDCDCE8DF5. Invalidar tras cambios de fuentes o decisiones. Fuentes: docs/gobierno/tareas/ML01.md; docs/ml/CONTRATO-SEMANTICO.md:5–27,64–79,133,137–138,152; docs/arquitectura/06-ML.md:9–15; docs/vigente/04-ML-VOZ-Y-CONTEXTO.md:6–9; docs/backend/AUTORIZACIONES-PRUEBAS.md:1077–1079,1179–1185.

## Intenciones enumeradas en la fuente arquitectónica, NO APROBADAS

| Identificadores candidatos | Significado expresado en las fuentes | Pendiente |
|---|---|---|
| CREATE_EVENT | Propuesta de creación con campos requeridos y agenda autorizada. | Esquema y catálogo definitivo. |
| UPDATE_EVENT, RESCHEDULE_EVENT | Propuesta de modificación o cambio de horario de evento identificado y revisión vigente. | Distinción de etiquetas y alcance exacto. |
| CANCEL_EVENT | Cancelación de un evento identificado y confirmación correspondiente. | Contrato final y diferenciación de eliminación. |
| QUERY_EVENTS, CHECK_AVAILABILITY | Consulta de agenda o disponibilidad en ámbito autorizado. | Resolución, límites y permisos concretos. |
| ASSIGN_EVENT, ACKNOWLEDGE_EVENT, COMPLETE_EVENT | Asignación, acuse o realización; actor, vínculo y revisión se verifican fuera del modelo. | Representación de múltiples responsables y contrato por operación. |
| SET_REMINDER | Recordatorio; aclarar evento, alcance y offset expresados según corresponda. | Etiquetas de alcance y resolución de destinatarios. |
| PROVIDE_INFORMATION, CONFIRM_ACTION, REJECT_ACTION | Respuestas a un contexto/borrador activo vinculado al actor. | Etiquetado definitivo y contrato de diálogo. |
| OUT_OF_SCOPE | Rechazo sin acción para entradas fuera de alcance; clase es una opción experimental. | Comparación contra métodos estadísticos OOD y calibración. |

La lista literal de 14 identificadores procede de docs/arquitectura/06-ML.md:13; la tabla agrupa nombres para lectura y no decide su fusión. CONTRATO-SEMANTICO.md:9–18 usa algunos nombres abreviados; no se presume equivalencia técnica aprobada. DELETE se menciona en el contrato como eliminación lógica, pero no aparece como etiqueta independiente en la lista de 06-ML:13. Comentarios, restauración, compartir y aprobación del propietario por NLU tienen reglas o uso contemplado, pero sus etiquetas/contratos exactos no están aprobados (CONTRATO-SEMANTICO.md:21–27,79). Mantener fuera de cualquier catálogo ejecutable hasta resolver su formalización; no confundir reglas de producto autorizadas con una etiqueta aprobada.

## Entidades BIO enumeradas en la fuente arquitectónica, NO APROBADAS

- Texto y tipo: EVENT_TITLE, EVENT_TYPE, REASON, LOCATION, ADDRESS.
- Tiempo: DATE, WEEKDAY, TIME, END_TIME, DURATION, RECURRENCE, REMINDER_OFFSET.
- Referencias y roles: RELATED_PERSON, ASSIGNEE, CALENDAR_OWNER, EVENT_REFERENCE, CASE_REFERENCE.
- Otras: PRIORITY, STATUS.

Son los 19 nombres literales de docs/arquitectura/06-ML.md:13, agrupados sin decidir jerarquía ni normalización. Categorías, modalidad, alcance general/por cita, responsables múltiples, referencias de solicitud y ámbito de serie se mencionan como información necesaria o candidata en CONTRATO-SEMANTICO.md:25–35,44,54–56,64,70–79; su etiqueta BIO, multiplicidad, límites y representación no están cerrados. No inventar nombres ni dar por aprobada una entidad nueva. Solo anotar lo expresado: prioridad omitida no genera span; default normal es determinista al crear, no salida extraída (líneas 70–73).

## Contrato mínimo que debe verificarse al diseñar

- Entrada: texto Unicode es-MX y contexto mínimo; salida candidata de intención, spans, confianza, flags y versión. Offsets por puntos de código Unicode, intervalo [inicio, fin); la conversión a UTF-16 necesita pruebas (ANOTACION-DATASET.md:5; 06-ML.md:13–15). Formato wire, valores obligatorios y versiones finales: pendientes.
- El modelo no genera SQL, no autoriza ni ejecuta y no infiere IDs. El backend autenticado resuelve referencias y revalida sesión, dueño, vínculo, recurso y revisión. Si hay ambigüedad, aclarar con alternativas autorizadas; sin opciones, pedir información sin revelar la existencia de datos privados.
- Cada mutación requiere confirmación individual mediante botón o comando de voz explícito para una propuesta vigente; la aprobación de una solicitud requiere además propietario original y desafío APPROVAL separado. La confirmación de asistente no es aprobación del propietario; NLU no recibe códigos. Propuesta de servidor de cinco minutos; no extender por aclaración o confirmar payload modificado. Fuente: vigente/04:6; ANOTACION-DATASET.md:65,73.
- Como máximo cinco instrucciones por comando, incluidas consultas: exceso se rechaza o aclara sin truncar ni ejecutar subconjunto. Limitar longitud de texto por evaluación posterior; 128 tokens no es límite de producto.
- Exclusivamente online EC2 para STT/NLU; no usar cliente offline ni pesos preentrenados para NLU. La salida hablada y STT conservan sus condiciones específicas y no deben confundirse con permiso.

## Casos de aceptación para definir y ejecutar posteriormente

Todos: NO EJECUTADOS. No son corpus ni datos de entrenamiento. Cada caso debe vincularse a implementación, comando y SHA cuando exista.

| Referencia | Escenario documentado | Resultado exigido |
|---|---|---|
| AP883–884 | Longitud de comando / exceso | Medir bytes, caracteres y tokens; al fijar límite rechazar sin truncar ni ejecutar parcialmente. |
| AP885 | Cinco instrucciones o exceso | Evaluar cinco; ante exceso rechazar o aclarar sin ejecución parcial. |
| AP975 | Ambigüedad múltiple | Separar hasta cinco instrucciones, confirmar individualmente y conservar OTP de aprobación cuando corresponda. |
| AP969 | Catálogo aún candidato | No declarar aprobadas listas ni entrenar como definitivas. |
| AP970 | Campo ambiguo o faltante | Pedir aclaración específica, conservar datos no afectados, no ejecutar. |
| AP971–972 | Homónimos o ausencia de opciones autorizadas | Mostrar solo alternativas permitidas con información mínima o solicitar más datos sin filtración. |
| AP973 | Revocación durante aclaración | Revalidar y denegar acceso o aplicación. |
| AP974 | Modificación de propuesta | Invalidar confirmación previa y requerir una nueva. |
| CONTRATO-SEMANTICO:19,137 | Negación, autocorrección, ruido, desconocido o baja confianza | Aclarar o rechazar sin mutación; comparar métodos OOD sin elegir umbrales por anticipado. |
| CONTRATO-SEMANTICO:19,70–79 | Hora AM/PM, lugar/motivo/dirección ausente, prioridad omitida o categoría ambigua | No inventar valores ni permisos; solicitar datos según el tipo y conservar las reglas deterministas confirmadas. |
| CONTRATO-SEMANTICO:21–27 | Solicitud de cambio por asistente o referencia privada | No mutar directamente ni revelar datos privados; el propietario conserva autoridad. |

## Decisiones y evidencias pendientes

1. Aprobación humana de producto del catálogo final, sus distinciones y cobertura. La autorización general para trabajo y decisiones técnicas no aprueba etiquetas de negocio por inferencia.
2. Resolución de DELETE y formalización o exclusión de comentario/restauración/compartir/aprobar; alcance, roles y seguridad se mantienen según las fuentes, sin inventar endpoints o clases.
3. Entidades para categorías/modalidades/alcance y series, multiplicidad, offsets exactos, normalización y límites wire; validar antes de generación o anotación.
4. Comparar opciones de rechazo OOD y calibración, límites de entrada y métricas/umbrales con evaluación futura; no seleccionar por propuesta.
5. A01 y mapeo de AP; para ML02 hacen falta además catálogo/guía/estrategia aprobados y revisión documentada del usuario. Sin corpus ni entrenamiento en este borrador.

## Actualización del inventario candidato 0.2.0

El archivo `packages/agenda_nlu/src/agenda_nlu/semantic_catalog.json` incluye descripciones en español y etiquetas candidatas para visibilidad, disponibilidad, zona, fecha final, mapa y destinatarios; distingue reasignar, retirar responsable, compartir, privacidad y operaciones sobre solicitudes de cambio de confirmar o rechazar una propuesta de diálogo. También representa comentarios y restauración. Estas etiquetas permiten preparar revisión y anotación candidata; ninguna acredita que una operación esté implementada, que tenga permisos o que el catálogo esté aprobado. Las reglas específicas de actor, propietario, autorización y OTP siguen en el backend y fuentes vigentes. La formalización para revisión sustituye la afirmación anterior de que aún no existen nombres candidatos, sin convertirlos en definitivos.

Las menciones son texto original; la resolución de zona, modalidad, fechas, identidades y referencias ocurre por separado. `IN_PERSON` es el valor canónico candidato para modalidad presencial; texto sin resolver requiere aclaración, y si se omite modalidad se solicita dirección conforme al valor presencial predeterminado. Para día completo, el extremo final normalizado es exclusivo; una fecha final expresada no debe copiarse ni convertirse silenciosamente sin una regla temporal verificada. Ningún extremo ni duración se inventa. Las respuestas de diálogo requieren contexto activo; la aportación de información vacía no completa el borrador. La comprobación semántica no valida vigencia del contexto ni concede permisos.

La función `prepare_request` transforma el diagnóstico en preguntas en español y señala la necesidad de una confirmación individual para mutaciones y aprobaciones; no crea ni confirma propuestas, ni acepta roles o identidades como autoridad. El servidor deberá crear la propuesta, vincularla al actor y propietario, verificar vigencia y permisos y, para aprobación, exigir el paso seguro separado. El contexto indicado y la resolución temporal son datos suministrados por el llamador, no pruebas de autorización. En creación ALL_DAY se pide fecha final expresada y un resultado temporal separado con extremo civil exclusivo; el llamador debe vincularlo a los datos vigentes y revalidarlo. No se convierte una mención textual directamente en extremo exclusivo.

`prepare_request_batch` recibe segmentación y estado de diálogo explícitos, valida el lote completo (máximo cinco) y conserva el orden y offsets al preparar cada pregunta. No deduce que un paso confirme otro ni emite acciones; cada mutación necesita propuesta y confirmación individual del servidor. La etiqueta DIALOGUE distingue respuestas de consultas en la preparación estructural. Ambigüedad de segmentación o exceso bloquean el lote entero, sin preparar un prefijo.
