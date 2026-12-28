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
