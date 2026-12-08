# A05 · Transporte HTTP de agenda manual

El adaptador monta las operaciones de [agenda manual](CONTRATO-AGENDA-MANUAL.md) bajo `/api/v1`. La fábrica `createAgendaIdentityHttpApp` de `apps/backend/src/agenda-identity-http.ts` compone LOGIN, recuperación inicial, agenda y, cuando recibe sus dependencias, el registro de A04 en un mismo canal por instancia. Comparte Prisma y reloj entre los servicios. El registro conserva el límite de JSON, CORS y CSRF del transporte de identidad. Verificar correo crea la credencial sin conceder sesión. PostgreSQL verifica la sesión, agenda, vínculo, privacidad y revisión dentro de cada operación.

| Método y ruta | Entrada | Resultado |
|---|---|---|
| GET `/calendar-contexts` | Sesión autenticada | 200 con `{ contexts }` personales y laborales vigentes. |
| GET `/calendars/:calendarId/catalog/:kind` | `kind` igual a `CATEGORY` o `MODALITY` | 200 con `{ entries }`, sujeto a sesión y vínculo vigentes. |
| POST `/calendars/:calendarId/catalog/:kind` | `{ name, color }` para categoría o `{ name }` para modalidad | 201 con `{ entry }`; 409 con `duplicate-name` si el nombre ya existe o `limit-reached` si se alcanzaron 10 entradas del tipo. |
| PATCH `/calendars/:calendarId/catalog/MODALITY/:entryId` | `{ name }` e `If-Match` con la revisión positiva entre comillas | 200 con `{ entry }`; cambia el nombre vigente y conserva el anterior en historial. |
| GET `/calendars/:calendarId/events` | Filtros combinables opcionales `text`, `title`, `reason`, `location`, `date` y `priority`; `page` y `pageSize` | 200 con `{ events }`. |
| GET `/calendars/:calendarId/deleted-events` | Sesión autenticada del propietario; `page` y `pageSize` opcionales | 200 con `{ events }` eliminados lógicamente de esa agenda. |
| GET `/calendars/:calendarId/events/:eventId` | Sesión autenticada | 200 con `{ event }`, o 404 si queda fuera del alcance. |
| GET `/calendars/:calendarId/events/:eventId/history` | Sesión autenticada del propietario; `page` y `pageSize` opcionales | 200 con `{ history }` de snapshots por revisión. |
| POST `/calendars/:calendarId/events` | Objeto de alta en JSON; acepta opcionalmente `categoryIds` con hasta 10 UUID distintos del catálogo de esa agenda | 201 con `{ event }`, incluyendo `categoryIds`. |
| PATCH `/calendars/:calendarId/events/:eventId` | Objeto completo de edición en JSON y `If-Match` | 200 con `{ event }`. |
| PATCH `/calendars/:calendarId/events/:eventId/categories` | `{ categoryIds }` con hasta 10 UUID distintos y `If-Match` | 200 con `{ event }`; modifica las categorías de la cita. |
| POST `/calendars/:calendarId/events/:eventId/cancel` | `{}` e `If-Match` | 200 con `{ event }`. |
| DELETE `/calendars/:calendarId/events/:eventId` | `If-Match` | 200 con `{ event }` tras eliminación lógica. |
| POST `/calendars/:calendarId/events/:eventId/restore` | `{}` e `If-Match` | 200 con `{ event }` tras restaurar. |

`If-Match` contiene la revisión positiva entre comillas, por ejemplo `"12"`. Si falta, devuelve 428. La revisión desactualizada devuelve 412. El servicio devuelve 404 si el recurso queda fuera del alcance, 401 para sesión inválida en el servicio, 400 para datos inválidos y 503 cuando falla el control de escritura o hay un error interno.

Un cruce devuelve 409 con `status`, períodos ocupados y confirmación. Para confirmar, se repite el alta, edición o restauración con `X-Agenda-Conflict-Confirmation` y los mismos datos. El servicio recalcula los cruces y verifica la confirmación. Otros estados de negocio devuelven 409 con el identificador del estado.

Web usa la cookie `__Host-agenda_access` y CORS con el origen HTTPS configurado. Un GET autorizado entrega el comprobante `X-Agenda-CSRF` como cabecera expuesta a ese origen. Cada mutación web exige esa cabecera. El comprobante se deriva mediante HMAC a partir de la credencial vigente y una clave de servidor dedicada de al menos 32 bytes. El cliente conserva el comprobante en RAM y lo vuelve a obtener cuando cambia la credencial. El servicio revalida la sesión en PostgreSQL aunque el comprobante coincida. El canal móvil usa Bearer y rechaza las señales de navegador. Las respuestas llevan `Cache-Control: no-store`.

El catálogo valida los colores mediante una política proporcionada por el servidor. Sin una política configurada se rechaza toda creación de categorías. El propietario crea categorías; las modalidades pueden crearse por propietario o asistente con vínculo vigente. Cada tipo admite hasta 10 entradas por agenda (una agenda por propietario). La creación serializa en el bloqueo de la agenda y rechaza nombres duplicados normalizados; los nombres históricos de modalidades no se reutilizan. Las escrituras requieren protección RPO verificable y comprobante CSRF en web. Las lecturas de catálogo admiten propietario o asistente con vínculo vigente.

Las citas pueden llevar cero o hasta 10 categorías del catálogo de su propia agenda; se rechazan IDs duplicados, ajenos o inexistentes. En el alta se envían como `categoryIds`. La asignación o reemplazo posterior usa `PATCH .../events/:eventId/categories`, exige revisión positiva en `If-Match` (428 si falta, 400 si el formato no vale, 412 si está desactualizada), sesión del propietario, protección de escritura y CSRF en web. Devuelve 404 para cita fuera del alcance y 400 para entrada o categorías inválidas; una falla de protección devuelve 503. La mutación incrementa revisión, guarda snapshot previo con categorías y registra auditoría dentro de la misma transacción. Vaciar `categoryIds` elimina todas las categorías. Los asistentes no pueden cambiar categorías, aunque pueden crear citas compartidas con categorías de esa agenda.

El renombrado de modalidades acepta propietario o asistente con vínculo vigente a la agenda; en web exige origen permitido, JSON y comprobante CSRF. Requiere `If-Match`; si falta devuelve 428, si el formato no es válido devuelve 400 y si la revisión ya cambió devuelve 412. El cambio se rechaza con 409 si el nombre normalizado ya existe, con 404 si la entrada no pertenece al catálogo de modalidades de esa agenda, con 401 si la sesión no es válida y con 503 si no se puede verificar la protección de escritura. El nombre anterior se conserva junto con la revisión que tenía; el renombre incrementa la revisión y registra el actor y la versión del vínculo. El historial de nombres se conserva, pero esta ruta no expone un endpoint para consultarlo ni reutiliza nombres retirados.

La búsqueda normaliza mayúsculas, acentos y secuencias de espacios en los campos disponibles y usa coincidencia literal. `text` busca en título, motivo, lugar y nombre de categoría; `title`, `reason` y `location` filtran cada campo. El filtro `category` selecciona una categoría por UUID. Los filtros se combinan con `date` y `priority`. La primera página se solicita con `page=1`; por defecto devuelve 25 resultados, con `pageSize` entre 1 y 100. Las páginas y tamaños deben ser enteros positivos en formato decimal y los parámetros desconocidos o inválidos devuelven 400. Una página sin coincidencias devuelve `{ events: [] }`; la respuesta no incluye conteo total. Se ordena por fecha civil, hora de inicio y UUID para desempatar. La autorización se verifica antes de filtrar y paginar. Las búsquedas por persona, expediente y responsable siguen pendientes de sus relaciones. La búsqueda difusa continúa como capacidad posterior aprobada y no se aplica en esta primera etapa.

Las rutas de eliminados e historial solo autorizan actualmente al propietario original de la agenda. Un asistente recibe 404, incluso con vínculo activo, porque el sistema aún no conserva evidencia versionada de las concesiones históricas. El acceso histórico de asistentes queda pendiente de una política y concesión verificables. Las respuestas usan la sesión y controles de transporte descritos arriba. `page` y `pageSize` admiten enteros positivos, por defecto 1 y 25, con tamaño máximo 100.

El transporte y la funcionalidad A05 siguen parciales. La ruta de categorías, la búsqueda por categoría y la integración `categoryIds` están presentes en el código del worktree; las pruebas dirigidas existen, pero su ejecución y la campaña consolidada para esta revisión documental no se verificaron. Quedan pendientes la entrada desplegable, los filtros por intervalo, las búsquedas por relaciones aún no implementadas y otros flujos de modificación, retirada y privatización.

## Evidencia dirigida

Windows, Node 24.22.3 y PostgreSQL 18.7 efímero con datos ficticios. Base `9e366f3` con este cambio y la migración de purga en el árbol de trabajo.

- `pnpm test:integration apps/backend/tests/manual-agenda-http.integration.test.ts apps/backend/tests/recovery-http.integration.test.ts` · PASS, 5 pruebas. Evidencia parcial de AP1088 y regresión de CORS, credenciales, CSRF y revisión.
- `pnpm typecheck`, lint y formato de los archivos TypeScript modificados y `git diff --check` · PASS.

La prueba dirigida `apps/backend/tests/auth-http-boundary.test.ts` pasó en Node 24.22.3. Verifica respuestas vacías con `no-store` ante errores sintéticos de decodificación de parámetros e internos.

## Evidencia de composición local

Base `1595fc6` con la fábrica y prueba nuevas y la migración de catálogos en el mismo árbol de trabajo. Windows, Node 24.22.3 y PostgreSQL 18.7 efímero con datos ficticios. `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` pasó con 21 migraciones. `pnpm test:integration apps/backend/tests/agenda-identity-http.integration.test.ts` pasó 1 prueba de LOGIN HTTP, cookie HttpOnly/Secure, consulta de recuperación y alta de cita con la prueba CSRF emitida por la agenda. Evidencia parcial de composición y alcance autenticado. Pasaron ESLint y Prettier dirigidos y `git diff --check`.
