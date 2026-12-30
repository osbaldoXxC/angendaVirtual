# Web: agenda propia

[Volver al índice de funciones y encabezados HTTP](WEB-API.md)

Los ejemplos usan datos ficticios. El servidor comprueba el acceso a cada cita. Consulta los [encabezados comunes y el flujo de caché](WEB-API.md). Cuando se requiere `requestKey`, conserva la clave y el cuerpo ante un resultado incierto.

## Calendario con hora y cita

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `POST /api/v1/appointments/list` | Carga base/recarga de citas propias: `{"limit":25}`; página siguiente agrega `"cursor":"00000000-0000-4000-8000-000000000001"`. | `200 {calendarId,items,nextCursor}`; `400/401/404/503`. |
| `GET /api/v1/appointments/mine` | Resolver el calendario del titular para operaciones de agenda. Sin query ni cuerpo. | `200 {calendarId,ownerId}`; `401/404/503`. |
| `POST /api/v1/appointment-search/` | Consulta del rango visible: `{"type":"TIMED","rangeStart":"2027-01-12T00:00:00.000Z","rangeEnd":"2027-01-13T00:00:00.000Z"}`; página siguiente añade `"cursor":"00000000-0000-4000-8000-000000000001"`. | `200 {items,nextCursor}`; filas contienen datos resumidos y estados; `400/401/403/503`. |
| `GET /api/v1/appointments/:id` | Carga de detalle desde una fila del calendario. Sin query ni cuerpo. | `200` detalle y versión; `400/401/404/503`. |
| `POST /api/v1/appointments/` | Crear desde acción de calendario: `{"requestKey":"00000000-0000-4000-8000-000000000001","calendarId":"00000000-0000-4000-8000-000000000002","title":"Consulta","reason":"Seguimiento","place":"","modality":"VIRTUAL","meetingLink":"https://example.invalid/sala","phoneNumber":null,"priority":"NORMAL","visibility":"PRIVATE","timeZone":"America/Mexico_City","startsAt":"2027-01-12T10:00:00-06:00","endsAt":"2027-01-12T10:30:00-06:00","categoryIds":[]}`. `address` y `endsAt` pueden omitirse; modalidad personalizada usa `customModalityId`. Lugar y dirección son opcionales según el cambio W02. | `201 {id}`; replay idempotente `200 {id}`; `400/401/404/409/503`. Un solapamiento responde `409 {code:"OVERLAP_CONFIRMATION_REQUIRED",confirmationToken}` y requiere confirmar el caso mostrado. |
| `POST /api/v1/appointments/:id/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000003","baseVersion":3,"discardReminders":true,"title":"Consulta actualizada","reason":"Seguimiento","place":"","modality":"VIRTUAL","meetingLink":"https://example.invalid/sala","phoneNumber":null,"priority":"NORMAL","visibility":"PRIVATE","timeZone":"America/Mexico_City","startsAt":"2027-01-12T10:00:00-06:00","endsAt":"2027-01-12T10:30:00-06:00"}`. Dirección y fin opcionales; `customModalityId` solo para `CUSTOM`. | `200 {version}`; `409` puede devolver `OVERLAP_CONFIRMATION_REQUIRED`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/cancel` | `{"requestKey":"00000000-0000-4000-8000-000000000004","baseVersion":3,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/complete` | Mismo cuerpo de cancelación con una clave nueva. | `200 {version,completionRevision}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/deletion-preview` | Vista de impacto antes del borrado. Sin cuerpo. | `200 {version,assignments,impactToken}`; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/delete` | `{"requestKey":"00000000-0000-4000-8000-000000000005","baseVersion":3,"confirmed":true,"impactToken":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}` | `200 {version}`; `409` puede requerir token de solapamiento; `400/401/404/412/503`. |

La agenda no ofrece en este modo la papelera de citas con hora. El borrado desde detalle deja disponible restaurar esa cita mediante `POST /api/v1/appointments/:id/restore` con `{"requestKey":"00000000-0000-4000-8000-000000000021","baseVersion":4,"confirmed":true}`; responde `200 {version}` o `400/401/404/409/412/503`.

## Citas civiles sin hora

El calendario consulta fechas civiles con fin exclusivo. Los dos tipos son `DATE_ONLY` (fecha puntual) y `ALL_DAY` (intervalo con fin exclusivo y `busy`). Las citas civiles tienen prioridad, modalidad, visibilidad, categorías y versión igual que el detalle con hora; no usan `timeZone`, `startsAt` ni `endsAt`.

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `GET /api/v1/appointments/civil/range/:start/:end[/:cursor]` | Rango visible `YYYY-MM-DD` a `YYYY-MM-DD`, fin exclusivo; cursor UUID opcional en ruta. | `200 {items,nextCursor}`; `400/401/403/503`. |
| `GET /api/v1/appointments/civil/:id` | Cargar detalle civil y comprobar versión vigente. | `200` detalle incluye `type`, fechas, visibilidad, recurrencia y versión; `400/401/404/503`. |
| `POST /api/v1/appointments/civil` | Creación: `{"requestKey":"00000000-0000-4000-8000-000000000006","calendarId":"00000000-0000-4000-8000-000000000002","type":"DATE_ONLY","startDate":"2027-01-12","title":"Entrega","reason":"Límite","place":"","modality":"IN_PERSON","priority":"NORMAL","visibility":"PRIVATE","categoryIds":[]}`. Para `ALL_DAY` se envía además `endDate` y `busy`; modalidad virtual/teléfono/personalizada envía su campo correspondiente. | `201 {id}`; replay `200 {id}`; `400/401/404/409/503`. |
| `POST /api/v1/appointments/civil/:id/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000007","baseVersion":2,"title":"Entrega actualizada","reason":"Límite","place":"","modality":"IN_PERSON","priority":"NORMAL","categoryIds":[],"confirmed":true}`. Dirección, contacto y `customModalityId` aplican según modalidad. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/dates` | `{"requestKey":"00000000-0000-4000-8000-000000000008","baseVersion":2,"confirmed":true,"type":"ALL_DAY","startDate":"2027-01-12","endDate":"2027-01-14","busy":true}`. Para `DATE_ONLY` omite `endDate` y `busy`. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/cancel` | `{"requestKey":"00000000-0000-4000-8000-000000000009","baseVersion":2,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/complete` | Igual forma que cancelar, con clave nueva. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/delete` | Igual forma que cancelar, con clave nueva. | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/civil/:id/completion` | Historial de finalización mostrado junto a revisiones. | `200 {completion:null o {actorId,version,completedAt}}`; `400/401/404/503`. |
| `POST /api/v1/appointments/civil/:id/share` | `{"requestKey":"00000000-0000-4000-8000-000000000010","baseVersion":2,"viewers":[{"linkId":"00000000-0000-4000-8000-000000000011","revision":1}],"confirmed":true}`. El formulario envía `viewers` solo si se seleccionó audiencia; omite la propiedad para la opción de audiencia completa. | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/civil/:id/privatize` | `{"requestKey":"00000000-0000-4000-8000-000000000012","baseVersion":2,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |

Los selectores consultan los catálogos activos con GET sin cuerpo. Todas las rutas devuelven `200 {items,nextCursor}`. Usar hasta diez identificadores activos en `categoryIds` y seleccionar `customModalityId` para la modalidad personalizada.

| Ruta | Uso |
|---|---|
| `GET /api/v1/categories/` y `GET /api/v1/categories/page/:cursor` | Categorías propias. |
| `GET /api/v1/categories/owner/:ownerId[/page/:cursor]` | Categorías al crear por delegación. |
| `GET /api/v1/custom-modalities/me[/page/:cursor]` | Modalidades propias. |
| `GET /api/v1/custom-modalities/:ownerId[/page/:cursor]` | Modalidades de la agenda vinculada. |

Modalidades base `IN_PERSON`, `VIRTUAL`, `PHONE` y `CUSTOM`. Prioridad `LOW`, `NORMAL`, `HIGH` o `URGENT`.

Los colores de calendario son preferencias de presentación. `GET /api/v1/appointment-colors/` devuelve `{sessionId,colors:[{target,color}]}`. `POST /api/v1/appointment-colors/update` acepta `{"sessionId":"00000000-0000-4000-8000-000000000022","target":"civil","color":"#336699"}`; para quitar un color usa `color:null` y para reiniciar `{"sessionId":"00000000-0000-4000-8000-000000000022","reset":true}`. Éxito `204`; errores `400/401/404/503`.

## Visibilidad, responsables, comentarios e historial

| Método y ruta | Uso / JSON enviado | Respuesta y errores |
|---|---|---|
| `POST /api/v1/appointments/:id/share` | `{"requestKey":"00000000-0000-4000-8000-000000000013","baseVersion":3,"viewers":[{"linkId":"00000000-0000-4000-8000-000000000011","revision":1}],"confirmed":true}`; omite `viewers` para compartir con toda la audiencia elegible. | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/privatization-preview` | Preparar impacto de privatización; sin JSON. | `200 {version,impactToken,...}`; `400/401/403/404/409/503`. |
| `POST /api/v1/appointments/:id/privatize` | `{"requestKey":"00000000-0000-4000-8000-000000000014","baseVersion":3,"impactToken":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","confirmed":true}`; el valor ilustrativo se reemplaza por el token exacto del preview vigente. | `200 {version}`; `409` puede ser `IMPACT_CHANGED`, `STATE_CONFLICT` o `IDEMPOTENCY_CONFLICT`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/assign` | `{"requestKey":"00000000-0000-4000-8000-000000000015","baseVersion":3,"assigneeId":"00000000-0000-4000-8000-000000000011"}` | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/assignments[/page/:cursor]` | Panel de responsables del propietario; cursor UUID opcional en ruta. | `200 {items,nextCursor}`; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/assignments/:assignmentId/remove` | `{"requestKey":"00000000-0000-4000-8000-000000000016","baseVersion":3,"confirmed":true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/comments[/page/:cursor]` | Comentarios del detalle, cursor UUID opcional. | `200 {items,nextCursor}` con autor, texto, versión y fechas; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/comments` | `{"requestKey":"00000000-0000-4000-8000-000000000017","appointmentVersion":3,"text":"Nota ficticia"}` | `201 {id,version}`; replay `200`; `400/401/404/409/412/503`, incluido `COMMENT_UNAVAILABLE`. |
| `POST /api/v1/appointments/:id/comments/:commentId/edit` | `{"requestKey":"00000000-0000-4000-8000-000000000018","appointmentVersion":3,"commentVersion":1,"text":"Nota corregida"}` | `200 {id,version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/comments/:commentId/delete` | `{"requestKey":"00000000-0000-4000-8000-000000000019","appointmentVersion":3,"commentVersion":1,"confirmed":true}` | `200 {id,version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/revisions[/page/:cursor]` | Historial de revisiones de cita con hora; cursor entero de versión en ruta. Civil usa `GET /api/v1/appointments/civil/:id/revisions[/page/:cursor]`. | `200 {items,nextCursor}`; `400/401/404/503`. |
| `GET /api/v1/appointments/:id/historical-corrections` | Preparar formulario de corrección de cita pasada/completada. | `200` revisión histórica y versión actual; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/historical-corrections` | `{"requestKey":"00000000-0000-4000-8000-000000000020","baseVersion":3,"baseHistoricalRevision":1,"title":"Título corregido","reason":"Motivo actualizado","place":"","justification":"Corrección factual","confirmed":true}` | `200 {historicalRevision}`; `400/401/404/409/412/503`. El formulario web de corrección está montado para citas con hora. |
| `GET /api/v1/appointments/:id/historical-corrections/history[/page/:cursor]` | Historial paginado de correcciones; cursor entero de revisión. Civil usa `GET /api/v1/appointments/civil/:id/historical-corrections/history[/page/:cursor]`. | `200 {items,nextCursor}`; `400/401/404/503`. |

## Repetición de citas sin hora

La opción «Repetir cita sin hora» permite revisar las fechas y guardar un borrador. Guardar el borrador no activa la serie.

### POST /api/v1/appointments/civil/recurrence-preview

Enviar la regla y la ventana para consultar fechas. La respuesta 200 contiene `occurrences` con `date` y `ordinal`, y `nextOrdinal` para continuar cuando tenga valor. El intervalo debe ser un entero positivo. Se admite `DAILY`, `WEEKLY`, `MONTHLY` o `YEARLY`. Como alternativas a un número de repeticiones se admite `{"type":"NEVER"}` o `{"type":"UNTIL","date":"2032-04-01"}` en `end` de la regla.

```json
{"rule":{"startDate":"2032-03-03","frequency":"WEEKLY","interval":1,"end":{"type":"COUNT","count":3}},"window":{"start":"2032-03-03","end":"2032-04-01","nextOrdinal":0,"maxOccurrences":50,"maxScanned":1000}}
```

### POST /api/v1/civil-series-drafts/

Guardar la plantilla de la cita y la regla revisada. Responde 201 al crear o 200 al repetir la petición, con `id` y `state` igual a `DRAFT`. El cliente maneja 400 por datos inválidos, 401 por sesión, 404 por calendario inaccesible y 409 por conflicto.

```json
{"template":{"calendarId":"00000000-0000-4000-8000-000000000002","requestKey":"00000000-0000-4000-8000-000000000024","type":"DATE_ONLY","startDate":"2032-03-03","title":"Revisión","reason":"Revisar avances","place":"","visibility":"PRIVATE","modality":"IN_PERSON","priority":"NORMAL"},"rule":{"startDate":"2032-03-03","frequency":"WEEKLY","interval":1,"end":{"type":"COUNT","count":3}}}
```
