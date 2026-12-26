# Ari en el laboratorio local

Rama `feature/w01-agenda-compacta`. La revisión del 25 de diciembre de 2026 parte de `56b8e6b` y conserva los cambios de trabajo que ya estaban en la rama. El alcance de esta revisión es la web.

## Datos y consentimiento

- El nombre o la referencia de una persona forma parte del motivo de la cita. La petición usa el campo de descripción que ya guarda Agenda Virtual.
- PostgreSQL guarda la preferencia por cuenta y señales discretas de hora y período. Las claves opacas separan llamadas y reintentos. El servidor comprueba la revisión y el recibo de la cita guardada.
- Pausar excluye la cuenta de las sugerencias y los lotes. Borrar elimina las señales, invalida la generación de consentimiento y exige activación explícita para volver a aprender.
- El aprendizaje queda habilitable en la web del laboratorio con `AGENDA_ARI_LEARNING_LOCAL=1` junto con la configuración existente de AgendaNLU, voz y base sintética. La aplicación requiere la migración `20261225000100_ari_learning/migration.sql`. El `rollback.sql` de esa carpeta revierte solo las tablas de Ari y borra sus datos.

## Ejecución de un lote

Usar una base PostgreSQL desechable llamada `agenda_test`, con las migraciones aplicadas y publicada solo en `127.0.0.1`. Configurar `DATABASE_URL`, `AGENDA_ALLOW_SYNTHETIC_DB=1`, `AGENDA_TEST_PREPARED=1`, `AGENDA_SYNTHETIC_CLUSTER_ID`, `AGENDA_NLU_PYTHON_PATH` y una clave de laboratorio independiente `AGENDA_ARI_LAB_SNAPSHOT_KEY` de 32 bytes en hexadecimal.

El intérprete de laboratorio debe tener PyTorch. Si la instalación aprobada está en una ruta separada, pasar su ruta absoluta con `AGENDA_ARI_LAB_PYTHON_SITE`.

```powershell
pnpm --dir apps/backend exec tsx src/ari-learning-lab.ts --checkpoint C:/ruta-del-laboratorio/ari-checkpoint.json --threshold 3
```

`--watch` repite lotes. `--interval-seconds` configura el intervalo. `--force` ejecuta una evaluación puntual con señales disponibles. El planificador guarda el checkpoint después de revalidar la fuente. Python recibe solo un agregado acotado y genera el candidato en un directorio temporal. El modelo oficial permanece intacto.

## Verificación por superficie

| Superficie | Qué se comprueba |
| --- | --- |
| Aprendizaje por cuenta | Consentimiento, deduplicación, señales estructuradas, corrección interpretativa, preferencia y revocación. |
| Agenda web con Edge | Audio simulado, fin de turno, aclaraciones, retiro de la propuesta anterior, conservación de hora editada y descripción, confirmación y cierre. |
| Disponibilidad y escritura | La operación de creación revisa la franja en el servidor y usa el recibo de PostgreSQL para un reintento de la propuesta vigente. |
| Modelo | Procedencia de ejemplos sintéticos y evaluación aislada con PyTorch. Los casos de aceptación quedan fuera del entrenamiento. La promoción y la reversión se ejercitan con métricas ficticias en un simulador de laboratorio. |

La prueba HTTP autenticada con WAV sintético usó PostgreSQL 18.7 y Redis 8.0.5 desechables. La cita civil se guardó una vez tras dos botones concurrentes. En la cita con hora, el turno «Dije por la mañana» reemplazó la propuesta de las 23:00 por otra a las 11:00. Una confirmación de baja confianza dejó cero filas. La confirmación de alta confianza guardó una fila, el botón devolvió el mismo recibo al reintentar y se registró una única señal AM. La fila conservó la descripción con «Luis Pérez», Los Amparos y Calle Roble 24.

El ensayo independiente de la tienda de aprendizaje pasó con dos cuentas sobre la misma base desechable. Tres correcciones verificadas activaron una sugerencia AM solo para la cuenta con permiso. Pausar suprimió la sugerencia. Borrar devolvió cero señales y revocó las generaciones anteriores. La verificación de guardado en esta prueba de tienda usa un comprobador sintético.

```powershell
pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/ari-call-regression.integration.test.ts apps/backend/tests/ari-personalization-store.integration.test.ts --test-timeout 60000 --maxWorkers=1
```

El entorno de integración usa las guardas de custodia sintética del repositorio e incluye `AGENDA_SYNTHETIC_NLU_REDIS_PORT=55187`. El ensayo sintetiza el audio WAV en memoria con una voz de Windows y simula el reconocimiento y la clasificación. PostgreSQL guarda y devuelve la cita durante la prueba.

La conexión PostgreSQL → PyTorch se ejecutó con tres señales ficticias. El primer lote devolvió `evaluated_discarded`, el segundo no repitió el ciclo y después de borrar la cuenta sintética se retiró el checkpoint. La migración y su reversión se aplicaron y comprobaron en PostgreSQL desechable.

Con el mismo reparto sintético, el experimento entrenó cinco semillas sobre 96 ejemplos. La validación tuvo 16 ejemplos y el examen separado tuvo tres. Los aciertos de validación fueron 16, 14, 10, 15 y 16. El examen registró 3, 2, 3, 3 y 2 aciertos. El candidato fue descartado por falta de cobertura independiente agrupada y de métricas críticas comparables con el activo.

La última prueba de Edge midió siete intervalos de 26 a 113 ms desde la señal de fin de turno en el simulador hasta el inicio de la locución simulada. Estas cifras corresponden al recorrido de interfaz con audio y transporte simulados.

`pnpm verify` completó TypeScript, ESLint, 8734 pruebas Vitest y 33 pruebas Node/Edge en el corte integrado. Vitest omitió 37 casos condicionados. Las suites Python dirigidas de conversación, STT y entrenamiento completaron 46 pruebas y omitieron una que requiere un modelo local adicional.

Se revisaron los 56 ejemplos sintéticos y los 56 escenarios de aceptación del kit. El clasificador experimental reutilizó S023 para entrenamiento y conservó tres ejemplos del kit en el examen separado. Los demás ejemplos describen funciones, campos o contextos distintos de las etiquetas de ese clasificador. El nombre de una persona se prueba como descripción según la aclaración del usuario. Los escenarios de selección de clientes, homónimos y direcciones de catálogo quedan fuera de ese diseño.

| Casos del kit | Evidencia disponible |
| --- | --- |
| R03, R26 | Recorrido Edge de corrección de hora y creación de una propuesta nueva. La prueba de base de datos ejercita una corrección de período propia. |
| R11–R17, R20–R25 | Comandos independientes, rechazo de frases negativas o ambiguas, confianza baja y confirmación afirmativa. |
| R27–R29 | Confirmaciones concurrentes, fila única e identificación del mismo recibo en la sesión vigente. |
| R30–R38 | Pruebas enfocadas de propuesta activa, alcance, caducidad y estado; la tabla no acredita todos los casos como recorridos completos. |
| R39, R41 | Cierre de captura, reproducción simulada y procesamiento de un resultado final tras silencio. |
| M01–M10 | Pruebas de política, servicio durable en dos cuentas y comprobación del vínculo corrección–cita–señal en base desechable. |
| M11–M15 | Ejecución PyTorch con agregados sintéticos y ejercicios de promoción y reversión con métricas ficticias. |

## Límites

El modo en vivo envía fragmentos PCM de 16 kHz por HTTPS. Redis coordina un único trabajo STT y Vosk mantiene el reconocedor abierto hasta el final del turno. La conversación muestra los parciales, que se descartan al cerrar el turno. Solo el texto final pasa a revisión. La llamada exige una puntuación de al menos 0,85 para interpretar automáticamente o confirmar por voz. Si falta una puntuación válida, se puede revisar la transcripción o confirmar por botón. El umbral aún requiere validación con micrófonos y hablantes reales.

La llamada serializa captura y locución. El navegador puede volver a solicitar permiso entre turnos. La edición contextual se centra en la corrección de hora de una propuesta propia.

Al detectar un cruce propio, Ari consulta hasta tres alternativas en la agenda autorizada. Respeta la duración y contempla citas con hora y bloqueos de día completo. Al elegir una, vuelve a preparar la propuesta y pide confirmación. El guardado revalida la franja.

La propuesta y el contexto activo son efímeros. El reintento consulta el recibo durante una sesión de voz vigente. La recuperación tras reiniciar el proceso sigue pendiente. El experimento de modelos requiere cobertura independiente de las 28 intenciones antes de poder promover un modelo real.

## Laboratorio del micrófono

La prueba interactiva usa la web local en `https://localhost:5174`, un backend HTTPS en `127.0.0.1:8444`, PostgreSQL desechable en `127.0.0.1:55624` y Redis en `127.0.0.1:55625`. El laboratorio se inicia con `pnpm --dir apps/backend exec tsx tests/ari-microphone-lab.ts`. Requiere la identidad del clúster sintético, la variable `AGENDA_ARI_MIC_LAB` y un certificado local para la web y el backend. La carpeta del laboratorio contiene el ejecutable Python con Vosk, el modelo español verificado y la copia local de los artefactos de AgendaNLU.

El enlace de demostración abre una agenda ficticia durante la ventana de prueba. Incluye una cita mañana a las 10:00. Para ver las alternativas, prepara otra cita a esa hora y pulsa Confirmar. Selecciona un horario y revisa la nueva propuesta antes de confirmarla.

La prueba HTTP con una voz sintética y Vosk real observó ocho parciales antes de finalizar el turno. PostgreSQL detectó el cruce a las 10:00 y devolvió tres horarios. Al elegir las 10:30, la propuesta anterior dejó de estar vigente y la nueva se guardó después de confirmarla. En Microsoft Edge se verificaron los parciales visibles con audio sintético mediante Web Audio y se recorrieron la selección, la nueva revisión y el guardado tanto desde un mensaje escrito como desde una grabación revisada. El micrófono físico queda para la prueba interactiva.

El corte local parte de `56b8e6b` con cambios de trabajo, en Windows con Edge 158, PostgreSQL 18.7 y Redis 8.0.5 desechables. El recorrido de selección en la agenda propia y retiro de la propuesta anterior aporta evidencia parcial para AP999 y AP1000. Los ensayos HTTP y Edge de este apartado pasaron con datos ficticios. AP998 y la prueba con micrófono físico quedan como NO EJECUTADO en este corte.

`pnpm verify` pasó con 8738 pruebas Vitest, 37 omitidas por sus condiciones de ejecución y 33 pruebas Node/Edge. La compilación web y 35 pruebas dirigidas de Python pasaron. Una prueba Python requirió un artefacto adicional y quedó omitida.
