# Ari · llamada continua en la web

2026-12-28 · W02-UX · ARI-LLAMADA · Windows y Microsoft Edge. Base inicial 9220f30. Verificación local de los cambios sobre cbe107c. Sin servicios externos ni cambios en los permisos del servidor.

## Diagnóstico

- El cliente copiaba el resultado final de STT en el campo de dictado. Una confianza ausente o baja cerraba la llamada y pedía editar. La confianza es opcional según el contrato STT.
- El backend devuelve una revisión para las aclaraciones. Al recibirla, el cliente restauraba la instrucción y la revisión editable, lo que impedía volver a escuchar incluso después de «Hola».
- El texto del chat se generaba con las preguntas del NLU y el audio se elegía por estado. Ambos caminos podían dar respuestas diferentes.
- Se cerraba la sesión ante fallos transitorios. Las preguntas guiadas tenían indicadores propios capaces de mostrar escucha y reproducción al mismo tiempo.

## Funcionamiento y límites

El chat de texto y el dictado usan el formulario. El dictado deja una transcripción editable y espera el envío manual. Al iniciar una llamada, el formulario desaparece. La sesión pasa de IDLE a CONNECTING y ACTIVE. La pérdida del dispositivo o de conexión permite RECONNECTING. Al colgar se invalidan las operaciones y se liberan los recursos durante ENDING antes de ENDED. Cambiar de cuenta, perder autorización u ocultar la página conserva las protecciones de privacidad.

La llamada mantiene una pista durante los turnos normales. El identificador de sesión, la generación de la operación, la revisión del servidor y la identidad de la reproducción impiden aplicar eventos antiguos. Cada transcripción final válida se consume una vez. Las hipótesis parciales solo influyen en el tiempo de espera. Los mensajes de llamada se muestran en el historial de la interfaz en memoria. No se añadió almacenamiento de audio ni un historial persistente nuevo.

La máquina de turnos de `ari-call.ts` comunica LISTENING, USER_SPEAKING, WAITING_END, TRANSCRIBING, PROCESSING, ASSISTANT_SPEAKING, INTERRUPTED y RECOVERING. El audio anterior al inicio se conserva en RAM hasta 300 ms y se excluye la reproducción activa. El inicio exige 200 ms de actividad, el silencio normal 900 ms y las frases incompletas esperan hasta 2500 ms de silencio según las hipótesis disponibles. Los límites se evalúan por bloques de 1024 muestras a 16 kHz. El transporte WAV carece de hipótesis parciales. Los ajustes están en `callDefaults` y `streamDefaults`. Se mantiene el límite de 60 s por intervención.

El navegador recibe solicitudes de cancelación de eco, reducción de ruido y ganancia automática. El umbral sube durante la reproducción y su cola acústica. Se descarta la reproducción anterior cuando aparece voz sostenida. La capacidad real de separar hablantes depende del equipo.

`ari-reply.ts` acepta preguntas públicas conocidas. Si una respuesta no está catalogada, Ari solicita repetir la instrucción completa sin leer texto técnico ni campos potencialmente sensibles. El horario se anuncia solo con consentimiento vigente. El saludo aislado puede procesarse con confianza baja. En una prueba sintética, Vosk devolvió «consulta mis citas de mañana» con confianza mínima de 0,37 en «mis». Ari acepta también consultas personales acotadas de lectura con puntuación positiva si coinciden el parcial y el resultado final del mismo turno. Se admite la variación «mi citas» en el parcial. Si difieren las fechas, falta el parcial o se incluye otra acción, se mantiene el umbral habitual. Solo se envía el texto final a AgendaNLU. Ante otras transcripciones de baja confianza, Ari muestra una petición de repetición en pantalla y escucha de nuevo. Los resultados vacíos, inválidos u obsoletos se descartan en silencio. El envío por voz solo solicita interpretar. Las propuestas y confirmaciones mantienen las validaciones del backend y las aprobaciones independientes.

## Evidencia

| Escenarios | Comprobación |
| --- | --- |
| T01–T05, T11, T16, T17 | Edge, diez turnos con saludo y aclaraciones, un micrófono, una interpretación por revisión, mensajes y reproducción iguales, retorno a escucha y renderizados sucesivos. |
| T06, T08 | Unitarias de silencio, ruido, cola de eco, duración mínima, audio previo, actualización de hipótesis y pausa larga. |
| T07, T09, T12–T15 | Edge, interrupción durante reproducción y procesamiento, respuesta tardía, silenciar, reactivar, dictado separado, finalización de pista y confirmación de propuesta. |
| T10 | Edge, siete capturas consecutivas sin respuesta hablada, sin mensajes vacíos y con una sola respuesta al saludo siguiente. Otro caso interrumpe el streaming y comprueba el uso de WAV para la nueva intervención y el regreso al streaming en una consulta de agenda. |
| T18 | Diez saludos en una llamada con PCM de voz sintetizado en RAM, cinco por streaming y cinco por WAV. Edge, Vosk español, VoiceReviewSession, AgendaNLU y síntesis local con eventos de inicio y fin. Una apertura, una respuesta por turno y cero escrituras. |

El laboratorio T18 usa una pista Web Audio virtual y una base de datos de prueba con admisiones simuladas. Cada operación tiene una ejecución propia. Compartir una sola ejecución de 60 s entre los diez turnos del ensayo inicial agotaba su vigencia. Se corrigió el simulador sin cambiar los límites del servicio. No se midieron el micrófono y altavoz físicos, la latencia de red de producción ni la calidad acústica. AP411–416, AP424–425 y cobertura integral de interfaz siguen parciales.

## Recuperación del reconocimiento

La versión anterior hablaba tras cualquier captura fallida. Ese audio podía activar otra captura. Ahora se distingue un fallo del servicio de una frase dudosa y se usa un único aviso visual. Al recibir una frase válida se retira el aviso. Si falla el transporte en vivo, la siguiente intervención usa el flujo WAV autorizado en RAM. El usuario mantiene la llamada y el cliente vuelve a intentar el streaming después. No se reenvía el audio anterior. Una denegación de acceso no activa el reintento.

El transporte inicia el envío con el primer bloque disponible. Luego agrupa muestras PCM en paquetes de hasta 8192 bytes y envía el resto al cerrar el turno. Con bloques de 1024 muestras y red rápida, enviarlos individualmente agotaba las 256 secuencias en unos 16 segundos. La prueba en `apps/web/tests/ari-live-capture.test.ts` compara las 960 000 muestras de un minuto con los paquetes recibidos y comprueba orden, tamaño y número de secuencias.

## Reproducción

Ejecutar `pnpm verify`, `pnpm format:check` y `pnpm --dir apps/web build`. Para aislar los recorridos de interfaz usar `node --test apps/web/tests/assistant-chat.test.cjs`. El laboratorio opcional necesita Edge, una voz española local de Windows, el entorno Python de Ari, el modelo Vosk y los artefactos AgendaNLU ya instalados.

```powershell
$env:AGENDA_ARI_CALL_LAB = "1"
$env:AGENDA_STT_SYNTHETIC_LAB = Join-Path $HOME ".codex/worktrees/ari-mic-lab"
pnpm exec vitest run apps/backend/tests/nlu-text-turn.test.ts -t "T18:"
```

Las pruebas dirigidas de captura, reglas públicas, reproducción y contratos pasaron con 119 casos y 29 omitidos en esa selección. V8 sobre ari-call, ari-live-capture, ari-reply, localVoiceFeedback y wavMicrophone registró 97,13 % de líneas, 94,68 % de funciones, 88,05 % de ramas y 94,68 % de sentencias. La medición excluye los componentes React y no representa la cobertura global.

## Cierre local

PASS en `pnpm verify` con typecheck, lint, 8771 Vitest aprobadas, 38 omitidas y 46/46 de Node y Edge. El ensayo T18 se ejecutó por separado con su indicador habilitado. PASS en formato, compilación de la aplicación y comprobación TypeScript estricta adicional con ES2024. La campaña inicial reveló que el desmontaje intentaba limpiar un temporizador inexistente en 150 casos. La limpieza ahora comprueba si hay una reconexión programada. Los 150 casos pasaron al repetirlos. CI remota y despliegue no ejecutados.
