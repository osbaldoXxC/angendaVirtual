# Web: agenda propia

Inventario de peticiones que la interfaz de agenda habilita por defecto (`showPendingAgendaTools=false`). Se excluyen recordatorios, equipos y agenda delegada, documentados aparte. Los ejemplos usan valores ficticios. El backend autentica y autoriza cada operación; un UUID recibido del cliente no concede acceso.

## Transporte y errores compartidos

La web usa `apps/web/src/http.ts`: `credentials: same-origin`, `cache: no-store`, `redirect: error`, `Accept: application/json`; las escrituras JSON añaden `Content-Type: application/json` y `X-Agenda-CSRF: 1`. La cookie HttpOnly de sesión no se copia al cuerpo. `getWithSession` y `postReadWithSession` solo reintentan lecturas seguras después de refrescar sesión; las mutaciones no se repiten automáticamente. OPTIONS es preflight del boundary, no una operación de negocio.

En web el bearer de acceso no se acepta por `Authorization`: se resuelve desde la cookie protegida. Las respuestas de error suelen ser vacías; donde el servidor define `code`, se anota abajo. `401` requiere cerrar/revalidar sesión; `400` indica entrada inválida, `404` objeto no accesible/no encontrado, `409` conflicto de estado/idempotencia/impacto, `412` revisión obsoleta y `503` indisponibilidad. Las lecturas privadas no convierten fallo en datos vacíos.

## Calendario, detalle y búsqueda

| Método y ruta | Uso y solicitud | Respuesta y errores relevantes |
|---|---|---|
| `GET /api/v1/appointments/mine` | Resolver calendario del titular. Sin query ni JSON. Puede llevar `If-None-Match` en lecturas condicionales. | `200` representación `{calendarId, ownerId}` con `ETag`; `304` solo tras revalidar sesión y titular; `401/404/503`. |
| `POST /api/v1/appointments/list` | Panel de citas cargadas, solo cuando se revela la herramienta correspondiente. JSON `{limit:25,cursor?:uuid}`; paginación por cursor de cita propia. | `200 {calendarId,items,nextCursor}`; `400` cursor inválido, `401/404/503`. No es la consulta de rango mostrada en calendario. |
| `POST /api/v1/appointment-search/` | Calendario con hora, intervalo visible, paginado. JSON `{type:"TIMED",rangeStart,rangeEnd,cursor?}`; fechas ISO con zona/desplazamiento coherente. | `200 {items,nextCursor}`; cada fila incluye `id,title,startsAt,endsAt,priority,cancelledAt,completedAt`. `400/401/403/503`. |
| `GET /api/v1/appointments/civil/range/:start/:end[/:cursor]` | Calendario civil por límites de fecha ISO `YYYY-MM-DD` (fin exclusivo), opcional cursor. Sin JSON. | `200 {items,nextCursor}` con `DATE_ONLY`/`ALL_DAY`, `startDate`, posible `endDate`, prioridad y estados; `400/401/403/503`. |
| `GET /api/v1/appointments/:id` | Cargar detalle de cita con hora y su versión vigente. Sin query/JSON. | `200` detalle; `401/404/503`. ETag/304 si la lectura condicional se usa. |
| `GET /api/v1/appointments/civil/:id` | Cargar detalle editable civil y sus categorías. Sin query/JSON. | `200` detalle con `version`, modalidad, prioridad y `categoryIds`; `401/404/503`. |
| `POST /api/v1/appointment-search/tolerant/` | Búsqueda por texto/rango en la interfaz de consulta. JSON sigue el filtro de búsqueda (texto, rango, tipo y cursor opcional); no es una mutación. | `200` página de resultados; `400/401/403/503`. |
| `POST /api/v1/appointment-search/` | Búsqueda exacta de citas propias en componentes de consulta, con filtro JSON y cursor opcional. | `200` página; `400/401/403/503`. El hook del calendario envía el cuerpo `type/rangeStart/rangeEnd/cursor` indicado arriba. |

## Crear, editar y cambiar estado

Las horas son instantes ISO 8601 y `timeZone` una zona IANA. `endsAt` se omite para una cita sin hora de fin; `startsAt` identifica una cita con hora. Lugar y dirección son opcionales en este parche. Modalidad: `IN_PERSON`, `VIRTUAL`, `PHONE` o `CUSTOM`; `customModalityId` corresponde a la última. Prioridad: `LOW|NORMAL|HIGH|URGENT`; visibilidad y reglas de audiencia se validan en servidor. `categoryIds` admite hasta diez categorías activas.

| Método y ruta | JSON enviado por la web (ejemplo ficticio) | Éxito y errores |
|---|---|---|
| `POST /api/v1/appointments/` | `{requestKey:"<uuid>",calendarId:"<uuid>",title:"Consulta",reason:"Seguimiento",place:"",modality:"VIRTUAL",meetingLink:"https://example.invalid/sala",priority:"NORMAL",visibility:"PRIVATE",timeZone:"America/Mexico_City",startsAt:"2027-01-12T10:00:00-06:00",endsAt:"2027-01-12T10:30:00-06:00",categoryIds:["<uuid>"]}`. `address`, `phoneNumber`, `customModalityId` solo si aplican. | `201 {id}`; repetición idempotente `200`. `400/401/404/409/503`; escritura puede estar deshabilitada si no se demuestra protección RPO. |
| `POST /api/v1/appointments/:id/edit` | `{requestKey:"<uuid>",baseVersion:3,discardReminders:true,title:"Consulta",reason:"Seguimiento",place:"",modality:"VIRTUAL",meetingLink:"https://example.invalid/sala",priority:"NORMAL",visibility:"PRIVATE",timeZone:"America/Mexico_City",startsAt:"2027-01-12T10:00:00-06:00",endsAt:"2027-01-12T10:30:00-06:00"}`. Dirección/fin opcionales; interfaz confirma impacto antes de enviar. | `200 {version}`; `409` puede incluir `OVERLAP_CONFIRMATION_REQUIRED` y `confirmationToken`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/cancel` | `{requestKey:"<uuid>",baseVersion:3,confirmed:true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/complete` | `{requestKey:"<uuid>",baseVersion:3,confirmed:true}` | `200 {version,completionRevision}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/deletion-preview` | Confirmación previa; sin JSON. | `200 {version,assignments,impactToken}`; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/delete` | `{requestKey:"<uuid>",baseVersion:3,confirmed:true,impactToken:"<token-del-preview>"}` | `200 {version}`; `409 OVERLAP_CONFIRMATION_REQUIRED` puede pedir un `confirmationToken`; `400/401/404/412/503`. |
| `POST /api/v1/appointments/:id/restore` | `{requestKey:"<uuid>",baseVersion:3,confirmed:true}` (y confirmación de solapamiento si servidor la solicita). | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/deleted[ /page/:cursor ]` | Citas borradas del titular; cursor UUID en ruta. Sin JSON. | `200 {items,nextCursor}`; `401/503`. |

Para citas civiles, la interfaz usa `POST /api/v1/appointments/civil` para crear y `GET /api/v1/appointments/civil/:id` seguido de `POST /api/v1/appointments/civil/:id/edit` para editar. El cuerpo civil lleva `requestKey`, `baseVersion` (en edición), `confirmed:true`, `title`, `reason`, `place` opcional, `address` opcional, `modality`, campos de modalidad, `priority` y `categoryIds`; no lleva horas. `DATE_ONLY` usa fecha civil única; `ALL_DAY` usa inicio y fin exclusivos. Respuesta de edición `{version}`; creación confirma `{id,version}`. Cancelar, completar, borrar y restaurar usan respectivamente `POST /api/v1/appointments/civil/:id/{cancel,complete,delete,restore}` con clave idempotente, versión base y confirmación. Lectura de borradas: `GET /api/v1/appointments/civil/deleted[ /page/:cursor ]`. Errores siguen el contrato de transición anterior (`400/401/404/409/412/503`).

## Categorías, modalidades y apariencia

| Método y ruta | Solicitud | Respuesta / errores |
|---|---|---|
| `GET /api/v1/categories/` y `/page/:cursor` | Catálogo propio activo, páginas por cursor. Sin JSON. | `200 {items,nextCursor}`; `401/503`. |
| `GET /api/v1/categories/appointments/:id` | Categorías vinculadas a una cita propia. | `200` vínculo y revisión; `401/404/503`. |
| `POST /api/v1/categories/` | `{requestKey:"<uuid>",name:"Familia",color:"#336699"}` | `201` categoría (replay `200`); `400/401/409/503`. |
| `POST /api/v1/categories/appointments/:id` | `{requestKey:"<uuid>",baseVersion:3,categoryIds:["<uuid>"]}` | `200` revisión actualizada; `400/401/404/409/412/503`. |
| `POST /api/v1/categories/:id/edit` o `/:id/retire` | Mutación idempotente con `requestKey`, revisión base y datos de edición o confirmación de retiro. | `200`; `400/401/404/409/412/503`. |
| `GET /api/v1/custom-modalities/me[ /page/:cursor ]` | Modalidades personalizadas activas del propietario. | `200 {items,nextCursor}`; `401/503`. |
| `POST /api/v1/custom-modalities/me/create` o `/:id/{edit,retire}` | `requestKey`, revisión base cuando edita/retira, nombre y confirmación según acción. | `200/201`; `400/401/404/409/412/503`. El selector solo envía el ID seleccionado al crear/editar cita. |
| `GET /api/v1/custom-modalities/me/retired[ /page/:cursor ]`, `GET /api/v1/custom-modalities/me/:id/history[ /page/:cursor ]` | Historial de modalidades retiradas y versiones. | `200 {items,nextCursor}`; `401/404/503`. |
| `GET /api/v1/appointment-colors/` | Preferencias visuales de la sesión. Sin JSON. | `200 {sessionId,colors:[{target,color}]}`; `401/503`. |
| `POST /api/v1/appointment-colors/update` | `{sessionId,target:"<uuid>",color:"#336699"}`; quitar color usa `color:null`; reinicio `{sessionId,reset:true}`. | `204`; `400/401/404/503`. Son colores visuales, no permisos. |

## Comentarios, privacidad, asignaciones e historial

| Método y ruta | Solicitud | Respuesta / errores |
|---|---|---|
| `GET /api/v1/appointments/:id/comments[ /page/:cursor ]` | Leer comentarios autorizados, cursor UUID opcional en ruta. | `200 {items,nextCursor}`; cada fila expone autor, texto, versión y fechas; `401/404/503`. |
| `POST /api/v1/appointments/:id/comments` | `{requestKey:"<uuid>",appointmentVersion:3,text:"Nota ficticia"}` | `201` comentario; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/comments/:commentId/{edit,delete}` | `{requestKey:"<uuid>",appointmentVersion:3,commentVersion:1,text:"Texto corregido"}`; borrar usa `confirmed:true` en vez de `text`. | `200` comentario/confirmación; `400/401/404/409/412/503`. |
| `POST /api/v1/appointments/:id/privatization-preview` | `{baseVersion:3}`; calcula alcance y exige revisión previa. | `200` impacto/version/token; `400/401/404/503`. |
| `POST /api/v1/appointments/:id/privatize` | `{requestKey:"<uuid>",baseVersion:3,impactToken:"<token>",confirmed:true}` | `200 {version}`; `409 IMPACT_CHANGED|STATE_CONFLICT|IDEMPOTENCY_CONFLICT`, `412`, `400/401/404/503`. |
| `POST /api/v1/appointments/:id/share` | `{requestKey:"<uuid>",baseVersion:3,viewers:[{linkId:"<uuid>",revision:2}]}` o `{requestKey:"<uuid>",baseVersion:3,viewers:"all",confirmed:true}` elegido en el diálogo. | `200 {version}`; `400/401/404/409/412/503`. La audiencia se revalida en servidor. |
| `POST /api/v1/appointments/:id/assign` | `{requestKey:"<uuid>",baseVersion:3,assigneeId:"<uuid>"}` | `200 {version}`; `400/401/404/409/412/503`. Gestión exclusiva del propietario. |
| `GET /api/v1/appointments/:id/assignments[ /page/:cursor ]` | Historial/página de asignaciones del propietario. | `200 {items,nextCursor}`; `401/404/503`. |
| `POST /api/v1/appointments/:id/assignments/:assignmentId/remove` | `{requestKey:"<uuid>",baseVersion:3,confirmed:true}` | `200 {version}`; `400/401/404/409/412/503`. |
| `GET /api/v1/appointments/:id/events[ /page/:cursor ]` | Historial de eventos, pagina por cursor. | `200 {items,nextCursor}` (`id,actorId,operation,occurredAt`); `401/404/503`. |
| `GET /api/v1/appointments/:id/revisions[ /page/:cursor ]` | Historial de versiones de cita con hora; civil usa `/api/v1/appointments/civil/:id/revisions[ /page/:cursor ]`. | `200 {items,nextCursor}`; `401/404/503`. |
| `GET /api/v1/appointments/:id/historical-corrections` | Preparar corrección de cita completada/pasada y recibir `historicalRevision` y versión. Civil: prefijo `/civil/:id`. | `200` vista vigente; `401/404/503`. |
| `POST /api/v1/appointments/:id/historical-corrections` | `{requestKey:"<uuid>",baseVersion:3,baseHistoricalRevision:1,title:"Título corregido",reason:"Motivo",place:"",justification:"Corrección factual",confirmed:true}`. Civil usa `/civil/:id`. | `200` corrección guardada; `400/401/404/409/412/503`. Conserva el estado; no reactiva avisos. |
| `GET /api/v1/appointments/:id/historical-corrections/history[ /page/:cursor ]` | Historial de correcciones; civil usa prefijo `/civil/:id`. | `200 {items,nextCursor}`; `401/404/503`. |

Las rutas parametrizadas arriba se incluyen porque los componentes correspondientes están montados desde el detalle/agenda propia. No describen permisos delegados. El cliente debe descartar los datos privados al cambiar o perder sesión y volver a leer la versión antes de una nueva mutación.
