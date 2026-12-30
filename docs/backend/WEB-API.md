# Agenda Virtual · Funciones y peticiones de la web W02

Elige una sección para ver sus métodos, rutas, datos de entrada, respuestas y errores. Se incluyen las acciones disponibles según la sesión, los permisos y las funciones habilitadas en la demo local.

| Sección | Qué permite hacer |
| --- | --- |
| [Acceso y configuración](WEB-ACCESO.md) | Registro, verificación de correo, inicio de sesión y dispositivo, recuperación, sesiones, perfil con usuario y foto, apariencia y colores. |
| [Agenda](WEB-AGENDA.md) | Consultar fechas y detalles, crear y editar citas con o sin hora, completar, cancelar, borrar, compartir, asignar responsables, comentar, consultar historial y preparar repeticiones sin hora. |
| [Equipo y avisos](WEB-EQUIPO.md) | Invitar, aceptar o revocar vínculos, consultar agendas compartidas, crear por delegación, confirmar asignaciones, proponer y resolver cambios, consultar el buzón y gestionar recordatorios. |
| [Ari](WEB-ARI.md) | Conversación, historial, propuestas revisables, dictado y confirmación cuando están habilitados texto y voz. El micrófono requiere permiso. |

## Cómo leer las peticiones

Usar HTTPS y el mismo origen que sirve la web. En la demo es `https://127.0.0.1:5175`. Las rutas ya incluyen `/api/v1`. Conservar la barra final indicada. Reemplazar `:id` o `{id}` por el identificador autorizado y codificar cada segmento. Los corchetes indican un tramo opcional. Para paginar usar el valor devuelto por el servidor mientras `nextCursor` tenga valor. Los ejemplos son ficticios. Las listas de campos sin comillas describen la forma del objeto, no son cuerpos literales.

- El cliente usa `credentials: "same-origin"`, `cache: "no-store"`, `redirect: "error"` y `Accept: application/json`. GET se envía sin cuerpo. POST JSON incluye `Content-Type: application/json`, `X-Agenda-CSRF: 1` y el origen que genera el navegador. Para audio se envían bytes con `Content-Type: audio/wav`.
- El navegador administra `__Host-agenda_access`, `__Host-agenda_refresh` y `__Host-agenda_verified` según corresponda. Son cookies protegidas. No se copia su valor a JavaScript ni se envía Bearer. La cookie de tema `__Host-agenda-theme` solo controla la apariencia.
- El cliente agrega `X-Agenda-Remember: 1` al POST de `/api/v1/auth/login`, `/api/v1/auth/login/verify` y `/api/v1/auth/email/verify`. La demo muestra códigos localmente. El envío real a terceros no se comprobó.
- Para una operación con `requestKey`, generar un UUID nuevo por intención. Ante resultado incierto conservar la misma clave y el mismo cuerpo. Las versiones, revisiones, códigos y tokens de confirmación deben proceder del flujo vigente.

## Ejemplo de alta con hora

La persona indica título, descripción y día con hora de inicio. El formulario completa calendario, zona, modalidad, prioridad y visibilidad. Para una cita presencial puede dejar pendientes el lugar, la dirección y la hora de fin. La cookie en este ejemplo representa la que adjunta el navegador.

```http
POST /api/v1/appointments/ HTTP/1.1
Host: 127.0.0.1:5175
Origin: https://127.0.0.1:5175
Accept: application/json
Content-Type: application/json
X-Agenda-CSRF: 1
Cookie: __Host-agenda_access=<sesión>

{
  "requestKey": "00000000-0000-4000-8000-000000000001",
  "calendarId": "00000000-0000-4000-8000-000000000002",
  "title": "Visita",
  "reason": "Revisar el presupuesto",
  "place": "",
  "modality": "IN_PERSON",
  "meetingLink": null,
  "phoneNumber": null,
  "priority": "NORMAL",
  "visibility": "PRIVATE",
  "timeZone": "America/Mexico_City",
  "startsAt": "2027-04-16T10:00:00-06:00"
}
```

Éxito con 201 y un cuerpo como `{"id":"00000000-0000-4000-8000-000000000003"}`. Para indicar solo el día usar `POST /api/v1/appointments/civil` con los mismos encabezados y este cuerpo.

```json
{
  "requestKey": "00000000-0000-4000-8000-000000000004",
  "calendarId": "00000000-0000-4000-8000-000000000002",
  "type": "DATE_ONLY",
  "startDate": "2027-04-16",
  "title": "Entrega",
  "reason": "Entregar el presupuesto",
  "place": "",
  "modality": "IN_PERSON",
  "priority": "NORMAL",
  "visibility": "PRIVATE"
}
```

Para cambiar la fecha u hora de una cita compartida con hora, el asistente envía `patch.schedule` a `POST /api/v1/change-requests/`. La cita conserva su horario hasta que el propietario aprueba con un código vigente. Si el horario se cruza con otra cita, la versión cambió o el vínculo fue revocado, la aprobación se bloquea. Al aprobar, se cancelan los recordatorios pendientes y los responsables deben confirmar de nuevo. Ver [solicitudes y aprobación](WEB-EQUIPO.md).

## Precarga, sesión y caché

La primera entrada prepara las secciones y sus lecturas iniciales. La pantalla se mantiene al menos dos segundos y la espera de lecturas secundarias tiene un límite de 15 segundos. Los detalles y páginas adicionales se piden al abrirlos. Al recargar se prioriza la vista activa. Cambiar entre secciones preparadas conserva su estado.

```http
GET /api/v1/auth/sessions HTTP/1.1
Host: 127.0.0.1:5175
Accept: application/json
X-Agenda-Cache: 1
Cookie: __Host-agenda_access=<sesión>
```

El cliente usa `currentSessionId` y trata `calendarKey` como secreto. La clave de cifrado permanece en memoria. Para las páginas propias de `POST /api/v1/appointments/list`, `POST /api/v1/appointment-search/` y `GET /api/v1/appointments/civil/range/:start/:end[/:cursor]` se añaden estos encabezados cuando hay contexto de caché.

```http
X-Agenda-Session: <currentSessionId>
X-Agenda-Revision: <valor opaco de la última respuesta para esta consulta>
```

Omitir la revisión si falta la copia. El servidor comprueba sesión, acceso y contenido antes de autorizar la reutilización. Cuando coincide, GET devuelve 304 y POST 204 sin cuerpo. Con cambios devuelve 200 con datos y revisión nueva. El detalle con hora usa por separado `If-None-Match` con el `ETag` recibido. IndexedDB conserva hasta 32 páginas cifradas con AES-GCM, reutilizables hasta 24 horas por cuenta y sesión. Al salir se purgan. Sin revalidación en línea no se muestran copias privadas. Si falla el almacenamiento se consulta al servidor.

## Errores comunes

400 indica formato o datos inválidos. Ante 401 las lecturas con sesión pueden renovar una vez y repetir la consulta. 403 indica acceso denegado y 404 puede ocultar un recurso inaccesible. Ante 409 revisar el conflicto o la confirmación requerida. Ante 412 volver a leer la versión antes de decidir. 413 indica tamaño excesivo, 415 formato de medio incorrecto, 429 límite de intentos y 503 servicio o escritura temporalmente indisponible. No repetir automáticamente modificaciones.
