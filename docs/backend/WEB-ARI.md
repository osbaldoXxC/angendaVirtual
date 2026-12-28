# Ari web: peticiones accesibles

Alcance revisado en `apps/web/src` y contrastado con `apps/backend/src/ml-coordinator-http.ts`, `ml-coordinator.ts` y `nlu-history.ts`. Inventario de rutas que el cliente puede invocar desde Ari, chat, controles de aprendizaje o voz; no describe rutas internas del servidor. IDs de ejemplo son ficticios y UUID válidos de muestra.

## Activación y transporte común

- El transporte de Ari solo se crea si `VITE_AGENDA_NLU_TEXT === "1"` (`main.tsx`). Si falta, la vista no ofrece Ari y no se emiten sus peticiones.
- Voz requiere además `VITE_AGENDA_NLU_VOICE === "1"`; `createHttpNluTransport` usa esa bandera por defecto. Las rutas de voz solo se montan en backend web cuando el runtime tiene transcriptor/voz disponible. `feedbackEnabled` tiene valor por defecto `false` y `main.tsx` no lo activa; por ello la UI no muestra envío de valoración ni el transporte ofrece `feedback` en esta integración.
- `getWithSession` y `post` usan `credentials: same-origin`, `cache: no-store`, `redirect: error`, `Accept: application/json`. POST JSON añade `Content-Type: application/json` y `X-Agenda-CSRF: 1`. La sesión usa cookies HttpOnly; no se manda token en JSON. Lecturas `getWithSession` pueden hacer refresh tras 401 y repetir solo la lectura. Las mutaciones no se repiten automáticamente.
- En voz, el helper equivalente usa los mismos credenciales, cache, redirect, Accept y CSRF; su `Content-Type` es JSON o `audio/wav`. El servidor exige protección de origen/CSRF en métodos protegidos. Las rutas aceptan OPTIONS de preflight; no son llamadas funcionales emitidas por este cliente.
- Las rutas NLU se montan bajo `/api/v1/ml`. Ejemplos de cuerpo abajo muestran JSON efectivamente enviado, con UUID ficticios.

## Texto y propuesta NLU

| Método y ruta | Uso y cuerpo enviado | Respuesta útil / errores observables |
|---|---|---|
| `GET /api/v1/appointments/mine` | Antes de cada preparación, obtiene `ownerId` autorizado; sin query ni cuerpo. | 200 con `ownerId`; 401 sesión inválida; otros estados hacen que Ari devuelva no disponible. |
| `POST /api/v1/ml/` | Envía una sola instrucción. Ej.: `{"ownerId":"11111111-1111-4111-8111-111111111111","text":"¿Qué tengo mañana?","controls":[],"continuationId":null,"conversationId":null}`. `ownerId` UUID; texto recortado, 1–1024 unidades de string y hasta 512 caracteres Unicode, sin CR/LF; `controls` hasta 5 objetos con `timeZone` (string ≤128) y/o `visibility` (`PRIVATE`/`SHARED`); IDs opcionales UUID o null. | 201 `{id}`; 400 inválido; 401 no autorizado; 404 alcance no encontrado; 429 `{code:"QUEUE_SATURATED"}`; 503 no disponible. |
| `GET /api/v1/ml/{id}` | Consulta el mismo job; UUID del recibo 201, sin query/cuerpo. Ari inicia polling a 1 s (RUNNING) o 2 s (WAITING), hasta 120 s; errores de red/5xx retroceden hasta 5 s. | 200 estado `WAITING`, `RUNNING`, `CANCEL_REQUESTED`, `STOP_REQUIRED`, `CANCELLED`, `EXPIRED`, `SUCCEEDED` o `FAILED`; al tener resultado publicado, `SUCCEEDED` incluye `result`. 400 ID inválido; 401; 404; 503. |
| `POST /api/v1/ml/{id}/cancel` | Cancela al cerrar/reemplazar turno o al abortar; JSON `{}`. | 200 `{status:"cancelled"}` o 202 `{status:"cancellation-pending"}`; 400/401/404/503. El cliente ignora el cuerpo. |
| `POST /api/v1/ml/{id}/click` | Confirmar, descartar o confirmar solapamiento. Ej.: `{"action":"confirm","proposalId":"22222222-2222-4222-8222-222222222222"}`; `{"action":"discard","proposalId":"…"}`; `{"action":"confirm-overlap","proposalId":"…","confirmationToken":"token-recibido"}`. | 200 con estado de acción, posible token/alternativas; 401; 503. El cliente requiere `status` string, otros errores quedan como no disponible. |
| `POST /api/v1/ml/{id}/feedback` | **No activo en la integración web actual**: solo existiría si `feedbackEnabled` es true. El cuerpo de interfaz previsto es `{"rating":"positive","reason":"clarity"}`; rating `positive`/`negative`, reason opcional `accuracy`/`completeness`/`clarity`. | No se envía con el default y configuración de `main.tsx`. En runtime habilitado: 204; 400 inválido; 401; 404; 409 conflicto duplicado distinto; 503. |

La respuesta NLU publicada puede ser `review` (vistas/propuestas y respuestas), `clarification_required` o `unsupported`/`split_required` (preguntas). El cliente comprueba estado/estructura mínima antes de mostrarla; no confirma una mutación al recibir una propuesta.

## Conversaciones e historial de chat

Solo el modo chat (`interaction === "chat"`) activa `useChatHistory`. Cada carga primero obtiene `ownerId` desde `/api/v1/appointments/mine`, luego consulta los endpoints siguientes. No hay query de navegación; el hash `#chat=<uuid|new>` selecciona conversación en la UI y no se envía al backend.

| Método y ruta | Uso y datos | Respuesta útil / errores |
|---|---|---|
| `GET /api/v1/ml/history/recent/{ownerId}` | Lista recientes, sin cuerpo/query. | 200 `{conversations:[{id,title,revision,lastUsed}],nextCursor:null}` (máx. 10); 400/401/404/503. |
| `GET /api/v1/ml/history/{ownerId}/{conversationId}` | Abre mensajes existentes; UUIDs en segmentos de ruta, sin query/cuerpo. | 200 `{title,revision,messages:[{id,role,content}]}`; 400/401/404/503. Solo mensajes dentro de retención y ámbito autorizado. |
| `POST /api/v1/ml/history/rename` | Renombra. Ej.: `{"ownerId":"11111111-1111-4111-8111-111111111111","conversationId":"33333333-3333-4333-8333-333333333333","revision":2,"title":"Preparación semanal"}`. UUIDs, revisión entero positivo y título recortado no vacío. | 200 `{revision}`; 400/401/404/409 conflicto de revisión/503. |
| `POST /api/v1/ml/history/delete` | Elimina conversación. Ej.: `{"scope":"conversation","conversationId":"33333333-3333-4333-8333-333333333333"}`. | 204; 400/401/404/503. |

Al preparar texto en chat, el `conversationId` activo (o null) viaja dentro del POST NLU descrito arriba. El historial visual registra el ID de conversación devuelto por resultado; no hay un POST de historial separado para cada mensaje en este cliente.

## Aprendizaje de Ari

El panel llama a estas rutas cuando se monta y al elegir activar, pausar o borrar señales. Acceso web autenticado; sin query.

| Método y ruta | Cuerpo | Respuesta útil / errores |
|---|---|---|
| `GET /api/v1/ml/voice/learning` | Ninguno. | 200 `{"enabled":true,"available":true}` (booleanos); 401; 503. |
| `POST /api/v1/ml/voice/learning` | `{"action":"enable"}`, `{"action":"pause"}` o `{"action":"erase"}`. | 200 con `enabled` y `available`; 400 acción/JSON inválido; 401; 503. |

## Voz (bandera de voz activa)

Todas las peticiones de voz usan ID de sesión efímero devuelto al configurar. Las preferencias actuales del panel son `microphone:true`, `notices` booleano, `rate` número (default 1), `name`, `case`, `address`, `time`, `reason` booleanos (defaults false). La opción de llamada añade `handsFree:true`. El servidor vincula revisión de privacidad a cada transcripción/turno. El cliente solo envía WAV con 44–1,920,044 bytes (su límite local); backend valida `audio/wav`, codificación identity, longitud y contenido/estado. Audio se envía como bytes, no base64 JSON.

| Método y ruta | Cuerpo / parámetros | Respuesta útil / errores |
|---|---|---|
| `POST /api/v1/ml/voice/configure` | JSON de preferencias anterior; para llamada `{"microphone":true,"notices":true,"rate":1,"name":false,"case":false,"address":false,"time":false,"reason":false,"handsFree":true}`. | 200 `{status:"configured",id,revision,live?,corrections?}`; errores tratados normalmente como no disponible. El ID expira/revoca al cerrar y el servidor mantiene expiración temporal. |
| `POST /api/v1/ml/voice/{id}/transcribe/{revision}` | Bytes WAV, Content-Type `audio/wav`; revisión entera positiva en ruta. | 200 `{status:"review_required",text,revision,confidence?}` o estado de voz; 400 inválido/obsoleto, 401, 413 límite, 415 media, 503. Texto queda para revisión antes de enviarse a NLU. |
| `POST /api/v1/ml/voice/{id}/prepare` | JSON `{"revision":3,"text":"Revisar cita","controls":[]}`; mismo formato/límites de texto/control que NLU, sin ownerId/continuationId/conversationId. | 200 resultado de preparación NLU; 400 inválido/obsoleto, 401, 503. |
| `POST /api/v1/ml/voice/{id}/confirm/{revision}/{proposalId}` | Bytes WAV, `audio/wav`; confirma explícitamente un único borrador de voz. | Igual manejo de medios y errores de transcripción; resultado de confirmación 200. |
| `POST /api/v1/ml/voice/{id}/click` | Evento de click NLU, ej. `{"action":"discard","proposalId":"22222222-2222-4222-8222-222222222222"}`. | 200 resultado de click; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/alternative` | `{"proposalId":"22222222-2222-4222-8222-222222222222","startsAt":"2026-12-29T15:00:00.000Z"}`. | 200 alternativa/estado; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/correction` | `{"proposalId":"22222222-2222-4222-8222-222222222222","category":"morning","consent":true}`. Categorías accesibles: `morning`, `afternoon`, `evening`, `in_person`, `virtual`, `phone`, `unclear`; cliente exige consentimiento explícito. | 200 `status:"evaluated"` se interpreta como aceptado; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/revoke` | `{}` al cerrar voz o reemplazar sesión. | 204; 400/401/503. |
| `POST /api/v1/ml/voice/{id}/live/{turn}` | Solo si el servidor comunica `live:true`. JSON inicial `{"revision":3,"proposalId":"22222222-2222-4222-8222-222222222222"}` (proposalId opcional). | Respuesta de control/turno; errores se traducen a no disponible. |
| `POST /api/v1/ml/voice/{id}/live/{turn}/frame` | JSON por solicitud: `{"action":"state"}`; `{"action":"frame","seq":0,"pcm":"<base64 PCM ficticio>"}`; o `{"action":"finish","seq":1}`. Secuencia acotada, PCM base64, frames mantenidos temporalmente en RAM y cola local acotada a 12. | 200 estados `waiting`/`ready` y texto parcial cuando llega; 400/401/503. La ruta frame se usa para consultar estado, transmitir frames y finalizar. |

La búsqueda de rutas considera llamadas emitidas por componentes de Ari y su transporte; no incluye endpoints de voz o aprendizaje que no estén montados según capacidades del runtime, ni rutas de otras funciones de agenda/equipo. No se ejecutaron pruebas ni se afirma disponibilidad de backend en ejecución.
