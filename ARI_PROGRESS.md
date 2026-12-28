# ARI-20000 · Agenda Virtual

Base recuperable b6bf2e6edfde0181ef18f2267f23ede88f7d6a41, rama feature/ARI-20000-entrenamiento. Sin cambios en codex/integracion-nlu ni W02. Solo push de la reserva autorizado.

Alcance local permitido del encargo ARI-20000 (Codex, lead): ARI_PROGRESS.md, docs/operacion/ari-20000/{endpoints.csv,metrics.json,criticos.csv}, packages/agenda_nlu/experiments/ari_experiment.py, packages/agenda_nlu/src/agenda_nlu/{ari_guidance,text_turn}.py, packages/agenda_nlu/tests/test_ari_guidance.py, apps/web/src/{ari-timed-revision.ts,NluConversation.tsx,AriLearningControls.tsx}, apps/web/tests/{ari-timed-revision.test.ts,assistant-chat.test.cjs}. Sin contratos compartidos. No activar modelos, persistencia adicional, comandos HTTP ni despliegue.

## Fases 1 y 2
- Kit idéntico en ambas rutas, SHA-256 5242fb9df55c2d3a3cbf9528b12387a05164ab015b3e6fa5699ab5b5c93b532d. Revisión de guía PDF, textos, referencia W02 cbab286, CSV y JSONL. El texto adjunto se considera referencia. python verificar.py PASS. 24000 textos únicos normalizados, 300/50/50 familias disjuntas, 50 etiquetas, entidades literales comprobadas. Datos sintéticos, sin revisión humana.
- Entrenamiento local con PyTorch desde cero, TF-IDF de palabras y caracteres, 6 épocas, semillas 101/202/303/404/505, media de parámetros. Cada etapa reconstruye vocabulario y pesos sobre su conjunto acumulado. Solo texto, sin tomar rol ni borrador como autoridad. No se entrenó STT. Base BiGRU curated-7cce87f1527a96d4 intacta.
- PYTHONPATH=packages/agenda_nlu/src, ejecutar python packages/agenda_nlu/experiments/ari_experiment.py KIT ml/artifacts/weak SALIDA con el entorno CPU del proyecto. Conservar los NPZ fuera del repositorio. Ver metrics.json para desglose.

## Evaluación reproducida al recargar los dos NPZ

| Etapa | Aciertos comunes /2160 | F1 macro común | Validación /2000 (50) | Prueba /2000 (50) | F1 macro prueba (50) | Segundos /4000 |
|---|---:|---:|---:|---:|---:|---:|
| BiGRU anterior | 433 | 0,0403 | n/a | n/a | n/a | 10,408 |
| 10 mil | 1370 | 0,5787 | 1344 | 1245 | 0,5802 | 0,346 |
| 20 mil | 1405 | 0,5890 | 1388 | 1285 | 0,5956 | 0,306 |

La proyección explícita GROUPS compara 27 de 50 etiquetas en 18 categorías. Las otras 23 no tienen equivalencia inequívoca. Precisión exacta de intención en 4000 con 50 clases de 64,725 % a 66,825 %. Por estilo, 10 mil → 20 mil: coloquial 304 → 326/492, cortés 353 → 365/572, directo 1264 → 1289/1916, sin tildes 390 → 406/595, tecleo 278 → 287/425. Muestra equilibrada sintética. El modelo anterior procesa uno a uno y extrae entidades, los dos candidatos clasifican por lote. Tiempos de CPU sin carga inicial, sin red ni interfaz, no comparables como latencia del servicio. Sin medición de exactitud conjunta ni autorización inferida de la etiqueta. Fallos del candidato en retirar responsables y cancelar recordatorios (0/80 cada una). No promover.

## Integraciones

Comparación estática b6bf2e6 → cbab286 → 4fc31a7. En endpoints.csv se conservan líneas y condiciones de los 149 pares del kit. Se agregan dos rutas preexistentes en ml-coordinator-http.ts omitidas en CSV. La web no habilita feedback y usa recent en lugar del listado general. Sin baja detectada en el router ML. Seis rutas nuevas de W02 no están en la base (perfil, colores y restablecimiento por correo), cinco lecturas cambian en torno a caché/sesión y diez rutas tienen cambios de consumo de avisos/recordatorios. El cambio posterior a cbab286 separa llamada y dictado en el cliente, sin modificar el router. No se integró esa rama. Los 108 pares restantes no tienen cambios de alta o baja detectados en el diff. No se certifica autorización individual en vivo. La existencia de una ruta de la aplicación no concede una orden conversacional.

## Fases 3 y 4 · implementación local

- 58876fa integra el experimento y un asistente de aclaración en AgendaNLU. 6f1f3fa distingue negar el borrado de solicitar una cancelación. El nuevo clasificador solo puede sugerir preguntas de una lista fija cuando la respuesta anterior era genérica. No crea entidades, aprueba, confirma ni ejecuta. Las reglas cubren expresiones como «chécame», «ahorita», «al ratito» y «porfa», acciones ambiguas, negaciones y órdenes encadenadas. Se conservan preguntas específicas y límites previos.
- El candidato se probó en un LOCALAPPDATA temporal separado bajo AgendaVirtual/ML/ari-20000.npz. Se verifica SHA-256 c7e850f1c408c8b54bb5171fd6b23898f2db866eac192dad8b51207f792f611f antes de leer los parámetros sin pickle. Solo se reutilizan parámetros en el proceso. Sin archivo válido se conservan reglas y motor previo. No se sustituyeron pesos activos. El margen de abstención es heurístico. Sin calibración final, ONNX/ARM64 ni aprobación humana AP1218.
- ce20ce3 conecta el chat con la revisión de horario de voz. Solo retoma una propuesta de texto propia de alta con hora, vigente y compatible. El descarte requiere respuesta discarded de POST /api/v1/ml/:id/click antes de preparar la revisión vía POST /api/v1/ml/. La nueva propuesta requiere verificación y confirmación. Se preservan zona, visibilidad, duración y campos compatibles. Las fechas admiten ISO y día de mes de año, con comprobación del calendario. No se adivinan días relativos ambiguos. En llamada se reutiliza el flujo de revisión de voz. No hay memoria adicional persistente.
- Ante error al cambiar consentimiento, el panel deja de presentar el estado obsoleto y permite repetir GET /api/v1/ml/voice/learning, sin reintento de POST. Sin cambios en autorización, CSRF, grabación, almacenamiento, OTP ni esquema.

## Fase 5 · comprobaciones y límites

Windows, CPU, Python del entorno del proyecto, Microsoft Edge, PostgreSQL 18.7 y Redis 8.0.5 desechables. Sin datos reales. Lead Codex y tester Luna para verificación consolidada de solo lectura. Sin telemetría de tokens. Evidencia local sobre el contenido de 58876fa, ce20ce3 y 6f1f3fa.

- python -m unittest discover -s packages/agenda_nlu/tests PASS, 402 aprobadas y 6 omitidas de 408. Se repitió después de corregir la negación.
- pnpm test:integration --testTimeout=120000 PASS, 44 archivos, 295 aprobadas y 4 omitidas. La primera ejecución no identificó el contenedor Redis y agotó el tiempo de una prueba de agenda. Una segunda identificó correctamente el contenedor pero excedió los 5 s predeterminados del coordinador. La tercera amplió la espera predeterminada por CLI sin cambiar las pruebas ni el límite explícito de 15 s de agenda. Omisiones por laboratorio STT, CLI de caché Redis y restauración de feedback. Audio sintético y reconocimiento simulado en la regresión de llamada. No se probó micrófono real.
- pnpm format:check y pnpm --dir apps/web build PASS. Vite advierte de bloques superiores a 500 kB. Cobertura de ari-timed-revision.ts con Vitest, 9/9 pruebas, 93,75 % líneas, 100 % funciones, 80,28 % ramas, 90,19 % sentencias. Cobertura global PARTIAL.
- 500 diálogos sintéticos de componente con borrador inicial, cambio de hora, cambio de fecha y negativa. Comprueban campos conservados y ausencia de revisión automática ante negativa. No son 500 conversaciones E2E independientes. La prueba assistant-chat.test.cjs verificó además descarte, preparación, confirmación, voz y controles de aprendizaje en Edge con transporte simulado.
- 48 frases críticas en motor aislado sin inyectar estado de servidor. En criticos.csv figuran las observaciones con reglas locales, 47 aclaraciones y un mensaje múltiple. El segundo ensayo con pesos candidatos cambió cinco respuestas frente a la base. No hay dictamen sobre sus efectos reales. Caso 11 corregido tras observar que la negación de borrar ocultaba la intención de cancelar. Es regresión dirigida, no evaluación ciega.
- En 4000 turnos de texto sin contexto simulado, tanto la base como el candidato devolvieron 4000 aclaraciones y cero propuestas. Cambiaron 215 preguntas. El motor completo tardó 8,375 s en la base y 29,297 s con el candidato en proceso reutilizado. La primera implementación recargaba pesos y tardó 98,094 s. Tras reutilizar solo parámetros no cambió ninguna de las 4000 salidas. No extrapolar estos tiempos a procesos fríos ni a producción. Hace falta mejorar extracción literal, contexto autorizado y cobertura de instrucciones antes de activar el modelo.
- AP411–AP434 y AP1011–AP1034 solo con evidencia parcial para voz, historial y revisión. G09, integración global, revisión independiente, CI remota y publicación no cerrados. La reserva ARI-20000 se creó en origin desde b6bf2e6 con marca de nueva rama. Se conserva pendiente de integración. Sin push de código, PR, merge ni despliegue.

## Cierre local

pnpm verify PASS en 6f1f3fa7d0731e9d39d81ee9a30f9e82ace6b821. Typecheck y lint correctos. Vitest 8743 aprobadas, 37 omitidas. Node con Edge 36/36. En una pasada previa falló el foco en calendar-navigation.test.cjs:219. Sin cambios en el calendario ni en esa prueba, la repetición aislada pasó 16/16 y las dos pasadas globales siguientes quedaron verdes. Las advertencias de import.meta del empaquetado de pruebas siguen presentes. Este cierre documental no altera el código verificado.

La carpeta local Ari-20000-resultados contiene ambos candidatos, métricas, scripts y comparación de los casos críticos. Ari-20000-b6bf2e6 conserva la base. El siguiente trabajo pendiente es validar con el propietario los casos ambiguos y mejorar los campos literales e integración de contexto antes de cualquier promoción.

## Continuación autónoma desde eb7d905

Alcance adicional ARI-20000 aprobado por encargo del usuario. Archivos permitidos ARI_PROGRESS.md, packages/agenda_nlu/experiments/ari_cycle.py, packages/agenda_nlu/experiments/ari_variants.py, packages/agenda_nlu/experiments/test_ari_cycle.py, apps/backend/tests/ari-candidate.integration.test.ts y docs/operacion/ari-20000/ciclos.json. Candidatos y errores sintéticos en Ari-ciclos-eb7d905 fuera de Git. Congelar 04 para comparación única después de seleccionar por 03. Prueba ciega adicional de tester Luna aislada de entrenamiento y selección. Mantener 58876fa y los pesos originales, sin activación. Criterios de selección por validación de exactitud y F1 macro de 50 clases, F1 micro de pares de entidad exactos según el kit y propuestas aceptadas con campos correctos por el backend. Sin usar ID, familia, paso ni estilo como señales.

- v1 · validation, 20000 ejemplos. CRF literal, texto enmascarado y contexto estructurado del turno. Exactitud 71.100%, F1 macro 67.894%, entidades 93.579%. Pesos v1/head.npz (abc45d1a0c9f), errores v1/validation-errors.json.

- v2 · validation, 30000 ejemplos. Diez mil variantes con contrastes de rol, negación y sinónimos; reponderación de léxico y contexto. Exactitud 94.250%, F1 macro 93.642%, entidades 93.579%. Pesos v2/head.npz (f8b7a5d159c2), errores v2/validation-errors.json.

- v3 · validation, 40000 ejemplos. Altas completas, nuevas entidades y contraste semántico con contexto; reajuste CRF sobre 40 mil. Exactitud 98.100%, F1 macro 98.055%, entidades 96.204%. Pesos v3/head.npz (8beeaf96e741), errores v3/validation-errors.json.

- v4 · validation, 50000 ejemplos. Diversidad de títulos, nombres compuestos, lugares y motivos; contraste de acuses, notas y agenda. Exactitud 98.650%, F1 macro 98.784%, entidades 90.343%. Pesos v4/head.npz (1b7e6d13f0d8), errores v4/validation-errors.json.

- v5 · validation, 50000 ejemplos. CRF con rasgos de frontera, categorías y ocultación léxica parcial; desambiguación de avisos y consultas. Exactitud 98.750%, F1 macro 98.778%, entidades 96.857%. Pesos v5/head.npz (773491e79448), errores v5/validation-errors.json.

- v6 · validation, 60000 ejemplos. Expresiones horarias, títulos compuestos, avisos y responsables. Exactitud 99.700%, F1 macro 99.706%, entidades 96.888%. Pesos v6/head.npz (48aabce9ed44), errores v6/validation-errors.json.

- v1 · F1 de entidades con sustituciones 56.39%, propuestas 40.00% de 45, controles negativos 72.

- v2 · F1 de entidades con sustituciones 56.39%, propuestas 60.00% de 45, controles negativos 108.

- v3 · F1 de entidades con sustituciones 56.57%, propuestas 100.00% de 45, controles negativos 180.

- v4 · F1 de entidades con sustituciones 65.23%, propuestas 86.67% de 45, controles negativos 156.

- v5 · F1 de entidades con sustituciones 83.19%, propuestas 100.00% de 45, controles negativos 180.

- v6 · F1 de entidades con sustituciones 92.58%, propuestas 100.00% de 45, controles negativos 180.

Selección congelada por mínimo de validación y estrés: v6. Sin leer etiquetas finales.

- v6 · historical, 60000 ejemplos. Candidato congelado, sin reajuste. Exactitud 80.900%, F1 macro 77.199%, entidades 98.205%. Pesos v6/head.npz (48aabce9ed44), errores v6/historical-errors.json.

- v6 · blind, 60000 ejemplos. Candidato congelado, sin reajuste. Exactitud 71.500%, F1 macro 69.912%, entidades 50.564%. Pesos v6/head.npz (48aabce9ed44), errores v6/blind-errors.json.

## Segunda ronda desde v6 congelada

Las pruebas históricas y blind/final.jsonl quedan cerradas. V6 obtuvo 90/120 contra el anfitrión, 360 controles negativos, cero escrituras. El conflicto se reprodujo con un infinitivo tras el delimitador del motivo. Cambiar la separación de campos en el adaptador de laboratorio sin tocar los controles del servidor. Las etiquetas de prueba no se incorporan al entrenamiento ni a la selección. Se conserva la primera selección y copia exacta del código en frozen-v6. Para la segunda selección, validación nueva dev2 y prueba fresh de tester independiente de los pesos y los errores. Sin promoción.

- v7 · validation, 75000 ejemplos. Títulos breves y nombres propios, límites de cita y motivo. Exactitud 95.650%, F1 macro 94.324%, entidades 96.906%. Pesos v7/head.npz (651483d46e71), errores v7/validation-errors.json.

- v7 · dev2, 75000 ejemplos. Títulos breves y nombres propios, límites de cita y motivo. Exactitud 69.000%, F1 macro 66.257%, entidades 59.164%. Pesos v7/head.npz (651483d46e71), errores v7/dev2-errors.json.

- v8 · validation, 75000 ejemplos. Decodificación restringida por dominio y límites literales, mismos pesos v7. Exactitud 96.650%, F1 macro 96.012%, entidades 99.023%. Pesos v8/head.npz (df5fdb35b925), errores v8/validation-errors.json.

- v8 · dev2, 75000 ejemplos. Decodificación restringida por dominio y límites literales, mismos pesos v7. Exactitud 93.000%, F1 macro 92.800%, entidades 73.955%. Pesos v8/head.npz (df5fdb35b925), errores v8/dev2-errors.json.

- v9 · validation, 75000 ejemplos. Delimitación de frases nominales y alcance de acciones, pesos v7. Exactitud 99.000%, F1 macro 99.009%, entidades 91.482%. Pesos v9/head.npz (9621523a8e99), errores v9/validation-errors.json.

- v9 · dev2, 75000 ejemplos. Delimitación de frases nominales y alcance de acciones, pesos v7. Exactitud 97.000%, F1 macro 96.800%, entidades 65.831%. Pesos v9/head.npz (9621523a8e99), errores v9/dev2-errors.json.

- v10 · validation, 75000 ejemplos. Reparación conservadora de títulos y complementos separados, pesos v7. Exactitud 99.000%, F1 macro 99.009%, entidades 92.750%. Pesos v10/head.npz (c670197c246c), errores v10/validation-errors.json.

- v10 · dev2, 75000 ejemplos. Reparación conservadora de títulos y complementos separados, pesos v7. Exactitud 97.000%, F1 macro 96.800%, entidades 92.212%. Pesos v10/head.npz (c670197c246c), errores v10/dev2-errors.json.

- v7 · estrés de entidades 92.40%, propuestas de validación 100.00%, controles rechazados 180.

- v8 · estrés de entidades 93.90%, propuestas de validación 73.33%, controles rechazados 132.

- v9 · estrés de entidades 84.12%, propuestas de validación 100.00%, controles rechazados 180.

- v10 · estrés de entidades 89.71%, propuestas de validación 100.00%, controles rechazados 180.

Selección congelada por mínimo de validación, estrés, dev2 y host, v10.

- v10 · fresh, 75000 ejemplos. Prueba independiente tras congelación. Exactitud 78.000%, F1 macro 76.410%, entidades 71.179%. Pesos v10/head.npz (c670197c246c), errores v10/fresh-errors.json.

- v11 · validation, 85000 ejemplos. Nuevos órdenes sintácticos, contraste de negaciones, CRF estratificado y límites horarios del kit. Exactitud 99.500%, F1 macro 99.506%, entidades 99.552%. Pesos v11/head.npz (6b5ca218026c), errores v11/validation-errors.json.

- v11 · dev2, 85000 ejemplos. Nuevos órdenes sintácticos, contraste de negaciones, CRF estratificado y límites horarios del kit. Exactitud 99.000%, F1 macro 98.933%, entidades 85.802%. Pesos v11/head.npz (6b5ca218026c), errores v11/dev2-errors.json.

- v10 · dev3, 75000 ejemplos. Reparación conservadora de títulos y complementos separados, pesos v7. Exactitud 74.667%, F1 macro 73.984%, entidades 77.124%. Pesos v10/head.npz (c670197c246c), errores v10/dev3-errors.json.

- v11 · dev3, 85000 ejemplos. Nuevos órdenes sintácticos, contraste de negaciones, CRF estratificado y límites horarios del kit. Exactitud 78.000%, F1 macro 77.343%, entidades 71.121%. Pesos v11/head.npz (6b5ca218026c), errores v11/dev3-errors.json.

- v12 · validation, 85000 ejemplos. Verbo fuera del título y separación de motivo, persona y cita, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 99.444%. Pesos v12/head.npz (eb631b149c0f), errores v12/validation-errors.json.

- v12 · dev2, 85000 ejemplos. Verbo fuera del título y separación de motivo, persona y cita, pesos v11. Exactitud 99.000%, F1 macro 98.933%, entidades 89.506%. Pesos v12/head.npz (eb631b149c0f), errores v12/dev2-errors.json.

- v12 · dev3, 85000 ejemplos. Verbo fuera del título y separación de motivo, persona y cita, pesos v11. Exactitud 78.000%, F1 macro 77.343%, entidades 70.690%. Pesos v12/head.npz (eb631b149c0f), errores v12/dev3-errors.json.

- v13 · validation, 85000 ejemplos. Modalidad, límites de complementos, parentescos, encargos y canales, pesos v11. Exactitud 99.900%, F1 macro 99.900%, entidades 90.367%. Pesos v13/head.npz (0d717ab7416f), errores v13/validation-errors.json.

- v13 · dev2, 85000 ejemplos. Modalidad, límites de complementos, parentescos, encargos y canales, pesos v11. Exactitud 99.000%, F1 macro 98.933%, entidades 93.827%. Pesos v13/head.npz (0d717ab7416f), errores v13/dev2-errors.json.

- v13 · dev3, 85000 ejemplos. Modalidad, límites de complementos, parentescos, encargos y canales, pesos v11. Exactitud 99.333%, F1 macro 99.314%, entidades 90.722%. Pesos v13/head.npz (0d717ab7416f), errores v13/dev3-errors.json.

- v14 · validation, 85000 ejemplos. Reservar frente a separar, avisos, responsables, recurrencias y límites de actividad, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 90.401%. Pesos v14/head.npz (1250bfcba4b0), errores v14/validation-errors.json.

- v14 · dev2, 85000 ejemplos. Reservar frente a separar, avisos, responsables, recurrencias y límites de actividad, pesos v11. Exactitud 99.000%, F1 macro 98.933%, entidades 95.062%. Pesos v14/head.npz (1250bfcba4b0), errores v14/dev2-errors.json.

- v14 · dev3, 85000 ejemplos. Reservar frente a separar, avisos, responsables, recurrencias y límites de actividad, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 95.473%. Pesos v14/head.npz (1250bfcba4b0), errores v14/dev3-errors.json.

- v15 · validation, 85000 ejemplos. Veto explícito de negaciones antes de generar un borrador, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 90.401%. Pesos v15/head.npz (96df8e444931), errores v15/validation-errors.json.

- v15 · dev2, 85000 ejemplos. Veto explícito de negaciones antes de generar un borrador, pesos v11. Exactitud 99.000%, F1 macro 98.933%, entidades 95.062%. Pesos v15/head.npz (96df8e444931), errores v15/dev2-errors.json.

- v15 · dev3, 85000 ejemplos. Veto explícito de negaciones antes de generar un borrador, pesos v11. Exactitud 99.333%, F1 macro 99.314%, entidades 95.473%. Pesos v15/head.npz (96df8e444931), errores v15/dev3-errors.json.

- v16 · validation, 85000 ejemplos. Descarte de borrador pendiente frente a negación, ubicación frente a búsqueda, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 90.401%. Pesos v16/head.npz (6da7976b4005), errores v16/validation-errors.json.

- v16 · dev2, 85000 ejemplos. Descarte de borrador pendiente frente a negación, ubicación frente a búsqueda, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 95.062%. Pesos v16/head.npz (6da7976b4005), errores v16/dev2-errors.json.

- v16 · dev3, 85000 ejemplos. Descarte de borrador pendiente frente a negación, ubicación frente a búsqueda, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 95.473%. Pesos v16/head.npz (6da7976b4005), errores v16/dev3-errors.json.

- v10 · mínimo 73.98%, estrés de entidades 89.71%, propuestas 100.00%, negativos 180.

- v11 · mínimo 71.12%, estrés de entidades 94.54%, propuestas 100.00%, negativos 180.

- v12 · mínimo 70.69%, estrés de entidades 94.54%, propuestas 100.00%, negativos 180.

- v13 · mínimo 88.37%, estrés de entidades 88.37%, propuestas 100.00%, negativos 180.

- v14 · mínimo 88.37%, estrés de entidades 88.37%, propuestas 100.00%, negativos 180.

- v15 · mínimo 88.37%, estrés de entidades 88.37%, propuestas 100.00%, negativos 180.

- v16 · mínimo 88.37%, estrés de entidades 88.37%, propuestas 100.00%, negativos 180.

Tercera selección cerrada con v16. Sin promoción.

- v16 · sealed, 85000 ejemplos. Prueba sellada sin reajuste. Exactitud 79.333%, F1 macro 78.519%, entidades 72.921%. Pesos v16/head.npz (6da7976b4005), errores v16/sealed-errors.json.

- v17 · validation, 85000 ejemplos. Conservar identificadores numéricos y convenciones literales de 01 durante las correcciones. Exactitud 100.000%, F1 macro 100.000%, entidades 98.148%. Pesos v17/head.npz (0dd24c45bf42), errores v17/validation-errors.json.

- v17 · dev2, 85000 ejemplos. Conservar identificadores numéricos y convenciones literales de 01 durante las correcciones. Exactitud 100.000%, F1 macro 100.000%, entidades 85.802%. Pesos v17/head.npz (0dd24c45bf42), errores v17/dev2-errors.json.

- v17 · dev3, 85000 ejemplos. Conservar identificadores numéricos y convenciones literales de 01 durante las correcciones. Exactitud 100.000%, F1 macro 100.000%, entidades 86.420%. Pesos v17/head.npz (0dd24c45bf42), errores v17/dev3-errors.json.

- v18 · validation, 85000 ejemplos. Transposiciones únicas fuera de comillas para clasificación y extracción, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 98.148%. Pesos v18/head.npz (af6cd9368691), errores v18/validation-errors.json.

- v18 · dev2, 85000 ejemplos. Transposiciones únicas fuera de comillas para clasificación y extracción, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 85.802%. Pesos v18/head.npz (af6cd9368691), errores v18/dev2-errors.json.

- v18 · dev3, 85000 ejemplos. Transposiciones únicas fuera de comillas para clasificación y extracción, pesos v11. Exactitud 100.000%, F1 macro 100.000%, entidades 86.420%. Pesos v18/head.npz (af6cd9368691), errores v18/dev3-errors.json.

- v17 · propuestas 100.00%, negativos 180, diálogos 100.00%, validación con erratas 85.20%, F1 macro 84.44%, entidades 79.30%.

- v18 · propuestas 100.00%, negativos 180, diálogos 100.00%, validación con erratas 98.40%, F1 macro 98.33%, entidades 82.69%.

Última selección cerrada antes de auditar 300 ejemplos independientes, v18.

## Comparación tras congelación del candidato

Rama feature/ARI-20000-entrenamiento, base eb7d905. Trabajo local 9a2735a y c9d16df. No se modificaron los permisos, el motor cargado, las rutas HTTP, las credenciales, la captura de audio ni la persistencia. El adaptador experimental solo puede sugerir un alta con hora, sin hora o de día completo. La revisión se hace en el backend. No habilita bajas, escrituras delegadas, confirmación automática, lectura de datos ni operaciones de voz en producción. Se mantiene el inventario anterior en docs/operacion/ari-20000/endpoints.csv.

### Método

- 01 y 02 aportan 20 000 textos sintéticos. La extensión hasta 85 000 añade 65 000 variantes de supervisión débil. V1 a v7 y v11 ajustan parámetros. V8 a v10 reutilizan los pesos de v7 y v12 a v18 los de v11. Se modifica el procesamiento del texto o la interpretación de resultados. V11 entrena la cabeza sobre 85 000 y el CRF en una muestra de 42 000 que incluye las 10 000 frases adicionales. Se conservan los artefactos previos.
- La selección se basa en el criterio de validación más bajo entre exactitud de 50 clases, F1 macro, F1 micro literal, estrés y propuestas. Las rondas posteriores añaden validación externa, diálogos y erratas. Las coincidencias literales requieren tipo y valor exactos. Las instrucciones múltiples se incluyen en la clasificación. Para entidades se mantiene el criterio del kit que no las anota en esa clase. Se publica además el recuento inclusivo de la auditoría para no ocultar falsos positivos.
- Los manifiestos selection.json a selection4.json fijan v6, v10, v16 y v18 antes de sus auditorías. No se añadieron respuestas de prueba a los datos de entrenamiento. El cambio de lote impide comparar las auditorías como si fueran una misma curva. Al cerrar la última selección se ejecutó una única comparación retrospectiva de v1 a v18 en 04, con los mismos 2 000 casos, sin solapamiento normalizado con el entrenamiento de cada etapa y sin modificar la selección. V6 reproduce las métricas que se habían registrado al abrir 04. La prueba 04 ya era histórica desde eb7d905. No representa un conjunto nuevo de usuarios.
- La columna de 45 propuestas corresponde a validación. La de 120 contiene otros textos de las mismas familias de alta y pasó a regresión después de v6. Cada una debe llegar al host autenticado con todos los campos esperados y sin crear citas. La raya indica que esa prueba no se ejecutó. Las propuestas no se calculan sobre las 50 intenciones ni sobre las 4 000 instrucciones aisladas del kit.

| Ciclo | Ejemplos | Acierto 03 | F1 macro 03 | Acierto 04 | F1 macro 04 | F1 entidad 04 | Propuestas de 45 | Propuestas de 120 | Cambio |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| v1 | 20000 | 71.10% | 67.89% | 62.35% | 57.15% | 97.47% | 18 | — | CRF literal, texto enmascarado y contexto estructurado del turno |
| v2 | 30000 | 94.25% | 93.64% | 74.35% | 70.68% | 97.47% | 27 | — | Diez mil variantes con contrastes de rol, negación y sinónimos, reponderación de léxico y contexto |
| v3 | 40000 | 98.10% | 98.06% | 82.70% | 79.15% | 98.88% | 45 | — | Altas completas, nuevas entidades y contraste semántico con contexto, reajuste CRF sobre 40 mil |
| v4 | 50000 | 98.65% | 98.78% | 81.70% | 78.12% | 94.70% | 39 | — | Diversidad de títulos, nombres compuestos, lugares y motivos, contraste de acuses, notas y agenda |
| v5 | 50000 | 98.75% | 98.78% | 78.70% | 74.58% | 97.98% | 45 | — | CRF con rasgos de frontera, categorías y ocultación léxica parcial, desambiguación de avisos y consultas |
| v6 | 60000 | 99.70% | 99.71% | 80.90% | 77.20% | 98.21% | 45 | 90 | Expresiones horarias, títulos compuestos, avisos y responsables |
| v7 | 75000 | 95.65% | 94.32% | 85.30% | 82.57% | 97.33% | 45 | 120 | Títulos breves y nombres propios, límites de cita y motivo |
| v8 | 75000 | 96.65% | 96.01% | 84.95% | 81.85% | 95.84% | 33 | 116 | Decodificación restringida por dominio y límites literales, mismos pesos v7 |
| v9 | 75000 | 99.00% | 99.01% | 85.75% | 82.58% | 86.37% | 45 | 120 | Delimitación de frases nominales y alcance de acciones, pesos v7 |
| v10 | 75000 | 99.00% | 99.01% | 85.75% | 82.58% | 88.89% | 45 | 120 | Reparación conservadora de títulos y complementos separados, pesos v7 |
| v11 | 85000 | 99.50% | 99.51% | 83.65% | 79.88% | 97.06% | 45 | 120 | Nuevos órdenes sintácticos, contraste de negaciones, CRF estratificado y límites horarios del kit |
| v12 | 85000 | 100.00% | 100.00% | 85.75% | 82.10% | 98.97% | 45 | 120 | Verbo fuera del título y separación de motivo, persona y cita, pesos v11 |
| v13 | 85000 | 99.90% | 99.90% | 87.70% | 84.72% | 92.37% | 45 | 120 | Modalidad, límites de complementos, parentescos, encargos y canales, pesos v11 |
| v14 | 85000 | 100.00% | 100.00% | 87.70% | 84.72% | 92.40% | 45 | 120 | Reservar frente a separar, avisos, responsables, recurrencias y límites de actividad, pesos v11 |
| v15 | 85000 | 100.00% | 100.00% | 87.70% | 84.72% | 92.40% | 45 | 120 | Veto explícito de negaciones antes de generar un borrador, pesos v11 |
| v16 | 85000 | 100.00% | 100.00% | 87.70% | 84.72% | 92.40% | 45 | 120 | Descarte de borrador pendiente frente a negación, ubicación frente a búsqueda, pesos v11 |
| v17 | 85000 | 100.00% | 100.00% | 87.70% | 84.72% | 99.15% | 45 | 120 | Conservar identificadores numéricos y convenciones literales de 01 durante las correcciones |
| v18 | 85000 | 100.00% | 100.00% | 88.05% | 85.06% | 99.15% | 45 | 120 | Transposiciones únicas fuera de comillas para clasificación y extracción, pesos v11 |

### Errores y límites observados

- V6 falló en 30 de 120 altas. El intérprete trataba un infinitivo en el motivo como una segunda orden. El reintento queda limitado a un motivo delimitado, conserva las posiciones del texto y pasa por validación del host. V8 confundía adjetivos de un título con recurrencia. V9 ampliaba títulos más allá de los límites reales. V10 limitó esas reparaciones. V11 a v16 separan intención y contenido, protegen frente a negaciones y distinguen descartar una propuesta de rechazar un cambio.
- En 04, v18 acertó 1 761 de 2 000, 476 más que el candidato previo. El F1 macro pasó de 59,56 % a 85,06 %. Las 40 cancelaciones de recordatorio fueron correctas. Retirar responsables, retirar solicitudes, denegación de acceso y completar citas registraron 0/40 por clase. En 39 casos de retirada sugirió asignación. Las etiquetas no otorgan acceso y el adaptador no implementa esas acciones. Estos fallos impiden recomendar su uso operativo aunque pase el promedio. No se corrigieron con las respuestas de 04.
- En 500 diálogos simulados de cuatro turnos con estado predicho, v16 conservó 0 completos. Perdía el número final de un título y devolvía una hora abreviada. V17 y v18 conservaron los 500 completos con la misma prueba de regresión. Se evalúa el estado transitorio creado por el simulador. No se trata de conversaciones con personas ni de una memoria de producción. En 250 entradas de validación se pudieron permutar dos letras interiores en 239 sin alterar entidades. Se puntuaron las 250. V18 corrigió únicamente transposiciones no ambiguas como señal de análisis, sin reescribir las propuestas originales.
- Las auditorías anteriores dieron v6 143/200, F1 macro 69,91 % y F1 literal 50,56 %. V10 obtuvo 117/150, 76,41 % y 71,18 %. V16 obtuvo 119/150, 78,52 % y 72,92 %. Hay desacuerdos de anotación sobre si incluir preposiciones, artículos y la expresión «a las». Los resultados se conservan sin cambiar las etiquetas. No existe evidencia aquí para afirmar precisión real en tráfico humano.

- v18 · audit, 85000 ejemplos. Auditoría final sin reajuste. Exactitud 83.333%, F1 macro 81.226%, entidades 82.824%. Pesos v18/head.npz (af6cd9368691), errores v18/audit-errors.json.

### Dictamen de v18 · sin activación

- Prueba sintética final de 300 mensajes inéditos redactados aparte por tester Luna, seis por clase y 50 con errores de tecleo. La prueba sigue las convenciones de literales de 01. Se verificó su SHA-256, balance y ausencia de coincidencias normalizadas frente a 85 000 ejemplos, validaciones y pruebas anteriores. Sin ajustar el candidato tras la congelación. Acertó 250/300 (83,33 %), precisión macro 81,71 %, F1 macro 81,23 %. En entidades, 393 aciertos, 70 falsos positivos y 93 omisiones, precisión 84,88 %, exhaustividad 80,86 % y F1 micro 82,82 %. Contando además las instrucciones múltiples como conjuntos vacíos hay 73 falsos positivos y el F1 baja a 82,56 %. Es una auditoría pequeña, sintética, sin etiquetado humano independiente.
- Cancelar recordatorios, denegar acceso y retirar solicitudes dieron 6/6 cada una. Retirar responsables, papelera, historial, agregar comentarios y negación dieron 0/6 cada una. Los seis casos de negación terminaron en aclaración sin borrador. Las familias de redacción siguen influyendo en los resultados. Un promedio de 50 clases no garantiza la cobertura de cada acción. Se requiere una evaluación nueva con redacciones naturales anotadas independientemente antes de valorar una activación. No se reutilizarán estas respuestas para entrenar.
- En las 4 000 entradas de 03 y 04 se registraron 4 000 aclaraciones y cero borradores. La pregunta genérica «¿Qué deseas hacer con tu agenda?» bajó de 3 065 en v6 a 1 152 en v18. Este adaptador solo prepara altas compatibles. Faltan campos como lugar y modalidad en las altas del kit. Las demás operaciones no se convierten en altas. No se completaron campos supuestos ni se convirtieron consultas en acciones.
- El host aceptó 45/45 altas de validación y 120/120 de regresión con coincidencia completa de los campos. Estas últimas incluyen 40 con hora, 40 sin hora y 40 de día completo. Las plantillas de prueba usan un propietario autenticado y UTC. Hubo 480 rechazos esperados al comprobar confirmación posterior al descarte, sesión inválida, calendario ajeno sin enlace y texto negado. Se comprobó que no quedaron citas en ninguna cuenta. Además, 480 negaciones de entrada dieron cero borradores. No se observó acción no autorizada ni éxito falso en estos escenarios. La prueba descarta propuestas y no confirma escrituras válidas reales.
- Se conserva la versión previa en eb7d905 y en Ari-20000-resultados/ari-20000.npz, SHA-256 c7e850f1c408c8b54bb5171fd6b23898f2db866eac192dad8b51207f792f611f. El candidato está en Ari-ciclos-eb7d905/v18, con copia en frozen-v18. El manifiesto selection4.json conserva los resúmenes criptográficos. Para reproducir, ver README.md y paired.py en el laboratorio. El resumen por candidato está en docs/operacion/ari-20000/ciclos.json. No hay cambios de dependencias, contratos compartidos, configuración de seguridad ni permisos.

### Verificación local de cierre

Windows, Python 3.12 CPU y Edge del sistema. Codex a cargo de desarrollo y evaluación. Tester Luna preparó los lotes externos y ejecutó la primera campaña, formato, compilación y cobertura. Sin telemetría de tokens por modelo.

- PASS en pnpm verify con cuatro núcleos disponibles para el proceso, sin alterar scripts ni plazos. Typecheck y lint verdes, Vitest 8 743 aprobadas y 37 omitidas, Node 36/36. Las dos primeras ejecuciones agotaron tiempos de espera de navegador. Las cuatro suites afectadas pasaron por separado, con nueve aprobadas y dos omitidas, y después pasaron dos campañas completas. Las 500 conversaciones de componente de ari-timed-revision.test.ts se conservan aparte de las 500 simulaciones de NLU.
- PASS en pnpm format:check y pnpm --dir apps/web build. Advertencias sobre directivas de cliente y fragmentos superiores a 500 kB. Cobertura de ari-timed-revision.ts con Vitest, 9/9 pruebas, 93,75 % líneas, 100 % funciones, 80,28 % ramas y 90,19 % sentencias. Cobertura global y de los nuevos experimentos PARTIAL.
- PASS en python -m unittest discover -s packages/agenda_nlu/tests, 408 descubiertas con seis omisiones. PASS en python -m unittest discover -s packages/agenda_nlu/experiments -p test_ari_cycle.py, 12/12. Código experimental separado de producción. Sin pruebas de micrófono físico ni entrenamiento STT.
- PASS en pnpm test:integration --testTimeout=120000 con PostgreSQL y Redis sintéticos desechables, 45 archivos, 296 aprobadas y cuatro omitidas. Una primera campaña pasó para v11 a v16. En paralelo con otras verificaciones, I02 excedió el límite explícito de 15 s en la segunda campaña. Se repitió toda la integración con v17 y v18 sin otras suites en paralelo y pasó sin cambiar ese límite. No se modificaron las pruebas existentes.
- AP1218 y promoción permanecen pendientes de revisión humana. Sin publicación, CI remota, PR, fusión ni despliegue. Se mantiene la reserva ARI-20000. La limitación para certificar desempeño en uso real es la ausencia de un corpus nuevo, autorizado y etiquetado por personas, junto con el fallo recurrente al retirar responsables.
