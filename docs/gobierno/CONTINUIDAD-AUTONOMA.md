# Continuidad autónoma

> **[Ratificación del 2026-12-15](RATIFICACION-2026-12-15.md).** Este documento es un antecedente de otra rama. Las órdenes de ejecución y prohibiciones de entonces no definen la fase actual. La programación sigue en pausa hasta orden expresa. Después, aplicar ORQUESTA, GIT-FLOW y las verificaciones del alcance. Prevalece sobre cualquier antecedente incompatible de este archivo.

Base: `origin/develop` ccaf2fe; rama local `codex/implementacion-intensiva`.
El usuario solicita implementación continua y prohíbe pruebas, verificaciones,
compilación y aplicación de migraciones durante esta etapa. Ningún cambio de
esta rama se considera validado ni aprobado para producción.

- A04: routers de sesiones/recuperación, composición, selección restringida y
  fábrica LOGIN implementados sin validar. Cambio de contraseña depende de
  reautenticación de propósito propio; falta integración de proveedor y supervisión.
- A05: modelo, migración y HTTP para citas TIMED propias y mutaciones parciales;
  faltan variantes civiles, historia completa y demás casos. Escritos sin
  aplicar ni validar. Escrituras ordinarias cerradas por autoridad RPO sin
  evidencia recuperable; no se asegura RPO/RTO.
- A06: solicitudes, desafíos APPROVAL, invitaciones y revocación parcial de
  vínculos; comprobante APPROVAL y casos terminales siguen deshabilitados.
  Recordatorios y outbox preparados, sin despacho ni proveedor activos.
- W01/M01/M02: interfaces base y editor/listado preparados sin build ni
  dependencias aprobadas instaladas; clientes no equivalen a flujo validado.
- S01/S02: reglas parciales; faltan cifrado, reloj confiable, purga durable y
  sincronización real. A07: caché RAM con adaptador web sin integración validada.
- Pruebas futuras están centralizadas en `PLAN-PRUEBAS-PENDIENTES.md`; todas
  las agregadas en esta etapa figuran NO EJECUTADAS. No se mide porcentaje de
  implementación ni validación por falta de denominador verificable y mapeo.
- No se efectuó push, PR, merge, despliegue, gasto ni ejecución de migraciones.

Actualización: colaboración y gestión de sesiones en clientes preparadas; la
aprobación continúa deshabilitada; se añadieron listados de vínculos y solicitudes.
Finalización manual sin responsables y coordinación durable de cola ML escritas
sin aplicar ni validar; la promoción y ejecución ML permanecen cerradas.
Asignaciones, acuses y agendas compartidas se programaron sin validar; quedan sujetas a RPO y a integración de clientes. PostgreSQL portable permanece para uso manual y no se inició en esta etapa.

La vista web está servida localmente en 127.0.0.1:5173 para inspección visual;
el backend no está configurado ni activo y no existe login funcional demostrado.
Se añadieron composición de backend, proveedor Resend y lector local de rangos
de contraseñas; faltan credenciales, admisión durable y corpus aprobado.


Avance adicional: endpoints propios de recordatorios y preferencias generales,
citas civiles de creación/consulta, privatización y router NLU parcial preparados
sin ejecutar migraciones. Los clientes de privacidad, recordatorios y fechas
civiles están en integración. La recurrencia sigue pendiente de sus reglas de
expansión/excepciones; el router NLU no se monta mientras no exista ejecución.
Avance posterior: privatización y compartición explícitas, citas civiles,
preferencias de recordatorios y avisos internos de solicitudes escritos;
los envíos push y la ejecución de NLU siguen sin habilitarse. Las escrituras
de negocio permanecen cerradas por RPO. Rama remota: codex/implementacion-intensiva.
Avance posterior: servidor HTTPS local preparado, admisión durable configurable
para identidad/invitaciones y dependencias web/móvil fijadas; no se inició el
backend ni se generó cliente Prisma ni se aplicaron migraciones. Búsqueda propia,
ETag en RAM y vistas de calendario están implementadas sin validar. El router
NLU sigue sin montar; no hay inferencia activa. Persistencia SQLCipher es solo
candidata: no habilitar sin lease confiable y purga durable. La rama remota
codex/implementacion-intensiva contiene los commits enviados, sin PR.

Continuidad: la rama remota incluye candidatos NLU (tokenizadores, BIO,
baselines y modelos sin entrenar), cifrado y sincronización offline aislados,
y reloj/registro de purga candidatos. El modo offline sigue deshabilitado:
lease confiable, purga total, exclusión de respaldos y validación nativa no
están demostrados. No hay pesos, corpus aprobado ni inferencia activa.
No se ejecutaron pruebas ni migraciones; quedan registradas como NO EJECUTADA.

Avance reciente: registro de dispositivo push con cifrado y consentimiento,
transporte Expo aislado y configuración push opcional; el envío sigue sin
worker y no se ha activado. La migración 025 está escrita sin aplicar.
Reloj y ledger offline siguen siendo candidatos sin habilitación nativa.
No se realizaron pruebas ni se creó PR; la rama remota se actualizó.

Esquema: se añadieron modelos preliminares para citas civiles, categorías,
admisión, avisos internos y dispositivos push. Los CHECK, índices parciales y
triggers permanecen en SQL. No generar migraciones diferenciales ni declarar
compatibilidad sin una revisión posterior que descarte eliminaciones.


Recurrencia civil: calculador acotado y reanudable para frecuencias diaria, semanal, mensual y anual, escrito sin validar. No está conectado a series ni a API; faltan límites de producto, excepciones, persistencia, autorización y DST. No habilitar como funcionalidad completa.

La expansión civil cuenta con una vista previa autenticada y una interfaz web sin escritura. Es parcial y no crea series; faltan cliente móvil, contratos de series, excepciones y validación.

Vista previa de recurrencia civil conectada también en móvil; no crea series y requiere backend disponible. Falta validación en dispositivos.

Consulta autenticada de recordatorios pendientes para citas y destinatario propios, conectada a buzones web/móvil sin activar envíos; recordatorios recibidos como asistente permanecen pendientes. Sin validar.

Consulta de recordatorios asignados por propietario conectada a web y móvil; filtra por vínculo, asignación y cita vigente. Envío y validación siguen pendientes.

Consulta de revisiones TIMED propias conectada a web y móvil. No incluye todos los eventos de auditoría; corrección histórica y validación siguen pendientes.

Consulta propia de eventos TIMED registrados integrada con las revisiones web y móvil; otras tablas de auditoría y corrección histórica siguen pendientes. Sin validar.

ML: cálculo candidato de acuerdo de intenciones y spans para dos revisiones suministradas, sin ejecutar ni acreditar revisiones humanas; selección de métrica y umbrales permanece pendiente.

ML: registros inmutables candidatos de revisiones, discrepancias y consenso con huella estructural. La autenticación humana, persistencia y admisión a entrenamiento no están implementadas; ningún registro se considera aprobado por su huella.

ML: adaptador candidato une consenso con separación por grupos, verifica hash de texto y requiere verificador externo de procedencia. No existe verificador confiable, corpus aprobado ni entrenamiento habilitado; no confundir candidato con aprobación.

ML: preparación candidata de características integra split, vocabulario ajustado solo en train y etiquetas BIO explícitas sin truncar. Sin corpus aprobado, verificador confiable ni entrenamiento; no se validó.

Corrección histórica parcial de citas TIMED realizadas: título, motivo y lugar, con revisión independiente, justificación y snapshots; sin modificar acuses, realización ni avisos. Migración 026 escrita sin aplicar. No cubre citas pasadas no realizadas ni listado de correcciones. Bloqueada por RPO y sin validar; revisar esquema antes de migración diferencial.

Historial de correcciones TIMED propias disponible en consultas web y móvil; requiere migración 026 aplicada en entorno autorizado y validación pendiente. Corrección de pasadas no realizadas permanece pendiente.

La tabla de correcciones históricas conserva datos y bloquea borrado por FK: incorporar su tratamiento y la auditoría de 365 días al futuro diseño autorizado de purga; no existe job de purga activo. Consultas de agenda propia revalidan sesión y clientes de corrección descartan respuestas tras desmontaje; sin validar.

Corrección histórica ampliada al caso inequívoco de TIMED con fin explícito anterior al reloj del servidor, conservando estado y acuses; sin fin y frontera exacta siguen pendientes. RPO bloquea escrituras y no se validó.

Corrección de citas pasadas no realizadas falla cerrada si hay responsables activos o solicitudes pendientes; falta contrato para conservar acuses históricos sin atribuirlos a contenido corregido. Se revalida sesión tras los bloqueos. Sin validar.

Las solicitudes vencidas ya no bloquean por sí solas finalización, corrección, eliminación/restauración o categorías; se conserva su historial y se siguen bloqueando solicitudes vigentes. No se cambia su estado persistido ni se habilita aprobación. Sin validar.

El propietario conserva consulta de solicitudes históricas tras revocación, privatización o eliminación; el asistente requiere vínculo vigente y cita compartida. Las solicitudes ya vencidas no se reetiquetan al revocar y no bloquean compartir/privatizar. Sin validar.

Creación delegada TIMED compartida integrada con selector de propietario en web/móvil, con vínculo, RPO, auditoría y confirmación de cruces; migración 027 escrita sin aplicar. Selección de categorías del propietario en clientes y variantes civiles siguen pendientes. Sin validar; no generar migración diferencial sin revisar esquema.

Creación delegada ahora permite seleccionar hasta 10 categorías activas del propietario en web/móvil; consulta requiere vínculo vigente y creación revalida categoría. Sin validar ni aplicar migración 027.

Creación y consulta civil delegada para DATE_ONLY/ALL_DAY conectadas a web y móvil, solo compartidas con vínculo vigente; migración 028 escrita sin aplicar. No cubre edición, recordatorios ni categorías civiles, y no se validó. Escrituras bloqueadas por RPO.

Categorías iniciales 0–10 para citas civiles propias y delegadas, con nombres en listados y referencias históricas; migración 029 escrita sin aplicar. Búsqueda por categoría y cambios posteriores en citas civiles siguen pendientes. Sin validar y escrituras bloqueadas por RPO.

Búsqueda propia de citas civiles admite filtro por categoría y coincidencia literal/tolerante por nombre, con clientes web/móvil; depende de migración 029 y sigue sin validar.

Disponibilidad civil de días completos ocupados conectada en web y móvil, con fechas civiles y proyección sin detalles; ambas consultas de disponibilidad declaran cobertura incompleta para no inferir ausencia de eventos privados no representados. Sin validar.

Edición parcial de contenido civil propio conectada a web/móvil, con revisión y categorías históricas; solo acepta fechas futuras en todas las zonas hasta UTC+14. No cambia fecha ni visibilidad; zona efectiva, cambio de categorías, otros estados y límites civiles pendientes. Migración 030 escrita sin aplicar; RPO bloquea escrituras y no se validó.

Edición civil propia admite cambio de categorías activas manteniendo revisiones previas; con referencias retiradas conserva el conjunto y bloquea cambios ambiguos. Migración 031 para conjuntos vacíos previos escrita sin aplicar. RPO, validación y frontera civil siguen pendientes.

Consulta de revisiones civiles propias con categorías históricas conectada a web/móvil, sin validar. Eliminación y restauración civiles siguen pendientes por reglas de cruce y visibilidad; no existe purga activa.

Eliminación lógica y consulta de restauración civiles propias privadas conectadas a web/móvil; solo fechas indudablemente futuras, restauración hasta 90 días y si no hay otros eventos activos. No hay purga física ni restauración compartida; reglas completas de cruces y zona siguen pendientes. Migración 032 escrita sin aplicar, RPO bloquea escrituras y no se validó.

Restauración civil privada ahora descarta eventos que están inequívocamente fuera de las fechas civiles, usando una envolvente UTC conservadora solo para descartar cruces temporales. Posibles cruces continúan bloqueados hasta resolver sus reglas; no supone una hora ni duración para DATE_ONLY. Sin validar; RPO permanece bloqueado.

Retiro de categorías admite asociaciones exclusivamente históricas o a citas eliminadas, canceladas o finalizadas; preserva referencias y revisiones y no reactiva categorías al restaurar. Todavía bloquea citas civiles no eliminadas y TIMED pendientes incluso pasadas mientras se precisa la frontera temporal; edición con historial mantiene restricción. RPO bloquea escrituras; sin validar.

Categorías TIMED restauradas: la asignación conserva las referencias retiradas y bloquea cambios ambiguos mientras la política de nuevas asociaciones esté pendiente; web/móvil las muestran como históricas y deshabilitan el selector. La edición de otros campos no depende de ese selector. Sin validar; RPO bloquea escrituras.

Retiro de categorías también permite citas TIMED con fin conocido ya pasado y citas civiles con fechas inequívocamente pasadas en todas las zonas; mantiene bloqueos para TIMED sin fin y frontera civil actual; las series siguen pendientes. La comparación UTC-14 es conservadora y no asigna hora a una fecha civil. Sin validar y con RPO bloqueado.

Las listas web/móvil de citas civiles eliminadas permiten consultar el historial ya autorizado al propietario antes de restaurar; el endpoint de revisiones comprueba sesión y propiedad. Sin validar ni migraciones aplicadas.

Vista previa de recurrencia: web descarta respuestas tras desmontaje o cambio de generación y evita solicitudes simultáneas; móvil evita invalidar una solicitud en curso por doble pulsación. Solo calcula fechas, no crea series. Sin validar.

La vista previa civil admite un inicio de consulta distinto del inicio de la recurrencia en web/móvil; conserva ordinal y regla original, y pagina el cálculo acotado hasta alcanzar el rango elegido. No crea series ni citas. Sin validar.

Visibilidad civil propia futura integrada: compartir o hacer privada requiere confirmación y versión; revalida sesión/RPO, serializa con agenda y lectura compartida, conserva revisiones y categorías y no cambia vínculos. El modelo civil actual no admite asignaciones ni recordatorios: integrar su revocación antes de añadirlos. Sin validar; escrituras bloqueadas por RPO.

Eliminación civil propia futura ampliada a compartidas: la confirmación avisa que se retira acceso y la cita queda privada al eliminarse y restaurarse; conserva versiones y categorías. El modelo civil aún no admite asignaciones, solicitudes ni avisos; integrarlos en la transacción antes de habilitarlos. Conflictos de restauración y zona siguen parcialmente bloqueados; RPO bloquea escrituras. Sin validar.

Corrección histórica civil propia para DATE_ONLY y ALL_DAY inequívocamente pasadas conectada a web/móvil, con justificación, revisión histórica separada, historial paginado y preservación de estado, versión y categorías. No cubre citas eliminadas ni casos de frontera o futuras realizadas; el modelo civil todavía carece de responsables y recordatorios. Migración 033 escrita sin aplicar; RPO bloquea escrituras, sin validar.

Cancelación civil propia futura conectada a web/móvil: conserva cita, categoría e historial, identifica estado en listas y excluye ocupación, búsqueda activa y bloqueo de retiro de categoría. Canceladas no admiten aún edición, cambio de privacidad, eliminación o corrección; quedan pendientes sus casos de ciclo de vida y cancelación de avisos/responsables civiles futuros. Migración 034 escrita sin aplicar; RPO bloquea escrituras y no se validó.

Finalización manual civil propia conectada a web/móvil: registra actor y hora sin cambiar versión semántica; no reabre la cita y permite corrección histórica individual de realizadas. Citas civiles aún no tienen responsables ni avisos: aplicar sus reglas antes de incorporarlos. Ocupación de cita realizada futura conserva criterio existente TIMED, pendiente de política. Migración 035 escrita sin aplicar; RPO bloquea escrituras y no se validó.

Los calendarios web/móvil identifican citas civiles canceladas y realizadas. Las búsquedas propias civil literal/tolerante incluyen estados y conservan resultados cancelados para consulta histórica; no altera disponibilidad. Sin validar.

Las búsquedas literales y tolerantes TIMED incluyen el estado de realización; las consultas por rango web/móvil muestran canceladas y realizadas para los tres tipos y evitan doble solicitud. No altera disponibilidad ni convierte fechas civiles en horas. Sin validar.

Consulta de finalización civil restringida al propietario, con actor, hora y versión, integrada en el historial web/móvil; no expone clave de idempotencia ni activa escrituras. Sin validar y depende de migración 035 no aplicada.

Edición de fechas civiles futuras propias conectada en web/móvil: conserva tipo DATE_ONLY/ALL_DAY, final exclusivo, categorías e historial; permite cambiar ocupación de día completo. Mientras se define política de cruces civiles rechaza posibles solapamientos y fechas ambiguas, sin inferir zona. No cubre responsables ni recordatorios civiles futuros; RPO bloquea escrituras. Sin validar.

Detalle de cita civil compartida en web/móvil: consulta dirección, modalidad, prioridad y revisión con vínculo vigente, sesión revalidada y bloqueo de lectura frente a privatización/eliminación. Si se pierde acceso, los clientes descartan la lista cargada. No incluye historial o permisos de edición. Sin validar.

Búsqueda propia por rango en web/móvil admite combinar texto literal y categoría; las citas TIMED también permiten filtrar por responsable vigente. Conserva filtros en paginación y no convierte fechas civiles a horas. Sin validar.

Búsqueda tolerante propia ahora admite filtro de rango para TIMED y fechas civiles, con cursores restringidos al mismo rango y escaneo acotado. Web/móvil permiten combinar tolerancia, texto, rango y categoría; el asistente de texto no interpreta fechas. Sin validar.

Búsquedas propias literal y tolerante admiten filtro por prioridad para todos los tipos; rango y paginación conservan el filtro. Web/móvil destacan resultados urgentes sin añadir avisos ni permisos. Sin validar.

Catálogo personalizado de modalidades: alta, edición, retiro y consulta paginada para propietario o asistente con vínculo activo, con versiones, actor, recibos, historial y RPO, conectados a web/móvil. Aún no se puede asociar a citas: antes de habilitarlo integrar referencias históricas y bloqueo de retiro por citas activas, formularios y validación. Reutilización de nombres retirados queda bloqueada por regla pendiente. Migración 036 escrita sin aplicar; escrituras bloqueadas por RPO y sin validar.

Modalidades personalizadas integradas en creación y edición de citas civiles propias y creación delegada; cada cita conserva identidad y nombre asignado, y el catálogo bloquea retiro mientras haya citas civiles no terminales asociadas. La restauración preserva la referencia histórica retirada; aún faltan citas TIMED y frontera temporal fina para retiro. Migración 037 escrita sin aplicar; RPO bloquea escrituras y no se validó.

Modalidades personalizadas integradas en creación/edición TIMED propia y creación delegada, con selector web/móvil, nombre histórico y acceso compartido vigente. El retiro bloquea referencias TIMED y civiles no terminales; la frontera de citas pasadas sigue restringida. La edición por asistente continúa requiriendo aprobación. Migración 038 escrita sin aplicar; RPO bloquea escrituras y no se validó.

El retiro de modalidades admite citas civiles inequívocamente pasadas y TIMED con fin conocido pasado, conservando identificador y nombre histórico; bloquea fecha civil actual ambigua y citas sin fin. No amplía permisos ni reactiva modalidades. Sin validar; RPO sigue bloqueando escrituras.

Historial de modalidades propias, incluidas retiradas, accesible por identificador y paginado en web/móvil; requiere sesión y propiedad, sin conceder historia a asistentes. Las revisiones de citas muestran el nombre personalizado guardado en cada snapshot. Sin validar.

Las modalidades retiradas propias se consultan por lista paginada en web/móvil y permiten abrir su historial sin conocer el identificador. La consulta no reintroduce modalidades retiradas en selectores de nuevas citas ni expone historia de otros propietarios. Sin validar.

Contacto opcional de citas TIMED y civiles: enlace para modalidad virtual y teléfono para telefónica, como texto inerte, en creación propia/delegada, edición propia y detalle autorizado web/móvil. Al cambiar modalidad, el formulario advierte que elimina el contacto incompatible; API preserva valores omitidos y exige limpieza explícita. Formatos y validación específica siguen pendientes. Migración 039 escrita sin aplicar; RPO bloquea escrituras y la funcionalidad no está validada.

ML09: la API del coordinador admite metadatos de tipo STT o NLU (por defecto NLU) usando las mismas cuotas y permisos; no recibe audio ni ejecuta modelos. La sesión creadora puede solicitar cancelación tras revocación del vínculo, sin recuperar acceso al ámbito. Promoción, fencing, verificación de parada, formatos, motor, transmisión y validación real de duración siguen pendientes; sin pruebas y con RPO bloqueado.

Se corrigió el componente de calendario móvil que incluía una vista web fuera de la función: se conserva la vista nativa con navegación y estados de citas. Las fechas con hora mostradas mediante Intl en web y móvil solicitan formato de 12 horas sin alterar instantes ni fechas civiles. Sin validar en dispositivos o navegadores.

Calendarios web y móvil consultan citas TIMED de la ventana visible mediante búsqueda autenticada, con paginación, reintento y descarte de respuestas de ventanas anteriores; ya no dependen de la primera página de la lista general. Días civiles conservan su consulta separada. Sin validar; la creación de series y sus excepciones siguen pendientes.

El calendario web y móvil permite abrir el detalle propio de citas TIMED; deshabilita la selección durante operaciones pendientes y usa las mismas consultas autorizadas existentes. La consulta móvil descarta respuestas anteriores o posteriores al cierre de sesión. Citas civiles aún se abren desde su sección; sin validar.

El calendario web/móvil abre un detalle civil propio de solo lectura mediante consulta autenticada actualizada, con estados de cancelación y finalización; edición y demás operaciones permanecen en la sección de citas sin hora. Las respuestas tardías se descartan al cambiar o cerrar detalle. Sin validar.

Borradores inactivos de series civiles: migración 040, API propia con sesión, propiedad, idempotencia y RPO, y formularios/listado web y móvil. No generan ni programan citas; falta activación real, edición/descarte, excepciones, cambios de alcance y validación de referencias al activar. Migración no aplicada y funcionalidad sin validar.

Sincronización offline candidata compara UUID de sesión sin distinguir mayúsculas y conserva campos de contacto/modalidad en la revisión de conflictos; el modo offline sigue deshabilitado. Controles web respetan el esquema claro/oscuro y colores forzados; falta validación visual.

Series civiles: detalle e inspección orientativa de borradores en web/móvil, con revisión de referencias y fecha; proyección paginada para DATE_ONLY y ALL_DAY con duración civil. Son borradores inactivos: no se han integrado ocurrencias en agenda, disponibilidad, búsqueda, categorías ni ciclo de vida, y faltan reglas de excepciones. Activación sigue cerrada; sin validar.

Sesión móvil distingue búsquedas y vista previa POST de mutaciones para renovar credenciales en lecturas permitidas. La preparación offline candidata acepta modalidad personalizada y datos de contacto compatibles; offline continúa deshabilitado. Sin validar.

Series civiles: migración 041 agrega identidad, revisiones, referencias históricas y vínculo ordinal-cita; existe planificador de cambios de ocurrencias materializadas con preservación conservadora. No hay activación ni integración de ocurrencias con consultas y disponibilidad; excepciones y semántica de estados terminales siguen pendientes. Migración no aplicada. La proyección de borradores está disponible en web/móvil como consulta, sin crear citas.

El buzón web/móvil permite solicitar cancelación confirmada de recordatorios propios; un intento de entrega sin reconciliar impide confirmar cancelación. RPO sigue bloqueando escrituras y envíos siguen deshabilitados. Todo sin validar.

Borradores civiles inactivos: descarte confirmado propio con reintento idempotente; se quita contenido del registro activo y queda tombstone mínimo. Migración 042 escrita sin aplicar; no afirma borrado físico de respaldos/WAL.

Colaboración muestra rechazo o retiro según rol y estado. Selector de recordatorios consulta propietario y responsables vigentes, con confirmación individual; falta selección inicial múltiple y operación atómica por todos los destinatarios. RPO y entrega siguen cerrados; sin validar.

Selección inicial de recordatorios: propietario y responsables vigentes preseleccionados en web/móvil, modificación y confirmación conjunta; el backend revalida la lista completa y registra el lote atómicamente con idempotencia, deduplicación y máximo 20 por destinatario. Migración 043 escrita sin aplicar; cambios posteriores de destinatarios y entrega siguen pendientes.

Retiro de categorías/modalidades contempla referencias de series civiles preparadas, con tratamiento conservador de reglas indefinidas y fechas. Finalización propia/colectiva bloquea intentos de entrega sin reconciliar. No se activan series ni envíos; RPO sigue bloqueando escrituras y nada está validado.

Solicitudes de cambio muestran comparación autorizada de valores actuales/propuestos y aviso de versión, sin conceder aprobación. Configuraciones iniciales de recordatorios existentes se distinguen de respuestas inciertas; cambios posteriores siguen pendientes.

ML06 dispone de informes candidatos de intención, rechazo OOD y spans exactos, segmentados por operación/riesgo, y scores sin calibrar de la baseline. No se evaluó, entrenó, aprobó modelo ni se fijaron umbrales. Sin validar.

Calendario web/móvil permite editar contenido civil propio y consultar revisiones desde detalle; una solicitud incierta conserva el detalle para reintento y la ventana se renueva sin aceptar respuestas anteriores. Las demás acciones civiles siguen en su sección.

Web renueva sesión solo para consultas POST expresamente permitidas, sin reintentar mutaciones. ML05 incorpora primitivas de fecha relativa con reloj y zona explícitos y resolución de DST sin elegir offset automáticamente; falta integración NLU y validación. RPO sigue bloqueando escrituras. Sin pruebas.

Asignación de responsable conserva recordatorios confirmados de los destinatarios existentes, invalida reservas antiguas y bloquea entregas inciertas; no crea avisos para el nuevo responsable sin confirmación.

El detalle civil del calendario integra fechas, cancelación, finalización, visibilidad y eliminación con confirmación y conservación de reintentos. ML05 prepara campos temporales estructurados con aclaración de DST, sin interpretar comandos ni autorizar operaciones. RPO sigue cerrando escrituras; sin validar.

Búsquedas propias permiten abrir el detalle de resultados con hora. La agenda compartida integra acuse propio con confirmación/reintento y el detalle asignado incluye contacto bajo permisos vigentes. Sin validar; RPO sigue bloqueando escrituras.

ML05 añade borrador temporal en memoria delimitado por actor, propietario, sesión y diálogo, con aclaración y revalidación de reloj/zona. No interpreta ni confirma comandos; faltan gestor de diálogo y validación.

La agenda compartida permite confirmar finalización de asignación propia tras acuse, con reintento de la misma revisión; los permisos se revalidan en servidor. La búsqueda propia abre también detalles civiles y descarta resultados anteriores tras cambios.

ML05 dispone de una política candidata inmutable de contexto temporal de 30 minutos, aislada por ámbito y sin renovar por consulta; no autentica ni selecciona almacenamiento. Sin pruebas ni integración productiva; RPO sigue bloqueando escrituras.

Búsquedas propias web/móvil permiten seleccionar una categoría activa paginada y conservan filtro manual para históricas. Resultados por rango validan tipo y fechas y presentan instantes en formato de 12 horas. Sin validar.

ML06 añade informe descriptivo candidato de calibración sobre probabilidades suministradas, con intervalos definidos por evaluador y OOD separado; no entrena, selecciona umbrales ni demuestra calidad. Sin pruebas.

Revocación de vínculo preserva asignaciones de citas históricas y ya no deja que esas citas impidan retirar acceso; sigue conservadora ante asignaciones finalizadas en citas activas. La elección explícita del propietario como responsable está disponible en web/móvil.

ML08 prepara hasta cinco instrucciones estructuradas sin truncar ni interpretar texto y conserva la separación de confirmaciones; falta gestor de diálogo, modelo y autorización. Sin pruebas; RPO sigue bloqueando escrituras ordinarias.

Revocación de asistente crea acuse pendiente para la revisión vigente cuando devuelve una asignación nueva al propietario; se conserva la confirmación explícita y el historial. Búsquedas propias permiten seleccionar responsable entre propietario y colaboradores vigentes. Sin validar.

ML09 añade ciclo candidato en memoria para revisar/editar transcripción y vincular preparación a su revisión y ámbito. No conserva audio, no ejecuta STT ni autoriza acciones; integración y validación pendientes. RPO continúa bloqueando escrituras ordinarias.

Eliminación TIMED propia de cita compartida sin responsables ni solicitudes pendientes la deja privada, preservando historial y evitando reactivar acceso compartido al restaurar; el trigger vigente actualiza la época de visibilidad. Se bloquea si existe entrega incierta. Citas con responsables o solicitudes pendientes siguen sujetas a reglas incompletas; sin validar y RPO bloquea escrituras.

Las revisiones TIMED muestran actor y categorías en web/móvil; la consulta utiliza el último conjunto registrado hasta cada versión y distingue conjunto vacío de historia no disponible. Implementado sin validar; los datos legados anteriores al primer conjunto permanecen desconocidos.

Los borradores civiles inactivos incorporan edición con versión optimista y comprobantes idempotentes; web/móvil permiten modificar título, motivo, lugar e intervalo conservando los demás datos. Migración 044 escrita sin aplicar; faltan edición del resto de campos, activación de series y validación. RPO continúa cerrando escrituras.

El descarte de borradores exige la versión mostrada al confirmar y rechaza una edición concurrente; un reintento conserva la misma clave y versión. Contrato nuevo aún sin validar.

Los editores de borradores web/móvil amplían campos a fechas, prioridad, visibilidad, dirección, contacto de la modalidad vigente y reglas de recurrencia. El tipo, modalidad y categorías aún no se editan desde estos clientes; la serie sigue inactiva. Sin validar.

Actualización posterior: web/móvil permiten editar tipo, modalidad y categorías del borrador usando los catálogos existentes; las referencias previas se conservan hasta su retirada expresa. La inspección de disponibilidad sigue siendo orientativa y la activación permanece deshabilitada. Sin validar.

La inspección y proyección de borradores incluyen la versión consultada; web/móvil rechazan mezclar resultados de revisiones distintas y muestran más datos antes de confirmar una edición. Las consultas propias civiles y el detalle de calendario incluyen la identidad de una ocurrencia materializada cuando exista. No se activa ni materializa ninguna serie; integración restante y reglas de excepciones siguen pendientes. Sin validar.

LOGIN revierte la emisión si el desafío expira durante una espera de bloqueo; el listado de sesiones revalida acceso. Rechazo o retirada de solicitudes produce avisos internos y outbox transaccionales, con detalle sujeto a autorización vigente. Migración 045 escrita sin aplicar; despacho externo y validación siguen pendientes. RPO permanece cerrado.

Las solicitudes permiten proponer reasignación a un colaborador vigente del mismo propietario sin alterar la cita; web/móvil muestran origen y destino. Se preparó consumo OTP y mutación en una transacción, pero la aprobación permanece deshabilitada hasta integrar un resolvedor completo que revalide vínculos y asignaciones, auditoría y efectos. Las búsquedas propias identifican ocurrencias civiles materializadas; no crean ni activan series. Sin validar; RPO sigue cerrado.

Avance APPROVAL: API y composición opcionales conectan verificación OTP con resolvedor transaccional de cambios de texto, revisión, acuses, auditoría, aviso y recibo de reintento. Migraciones 046–047 escritas sin aplicar; el servidor normal no configura admisión ni proveedor y la aprobación sigue deshabilitada. Reasignación, clientes, límites de admisión, concurrencia y validación permanecen pendientes; RPO sigue cerrado.

Actualización posterior: web/móvil incorporan confirmación y código en memoria para cambios de texto elegibles. La composición opcional usa Resend y cuotas durables explícitas por usuario/sesión/global; no se suministraron credenciales ni cuotas y no se activó. Inicio incierto carece de replay; aprobación de reasignación, validación y migraciones siguen pendientes. RPO permanece cerrado.

Actualización posterior: el inicio OTP admite reintento idempotente con recibo sin código y migración 048 escrita sin aplicar; web/móvil conservan la clave en memoria. El resolvedor de APPROVAL incorpora reasignación con revisión del vínculo de destino capturada por servidor, historial y acuses, cancelación de avisos del responsable saliente y sin avisos automáticos para el entrante. Solicitudes antiguas sin revisión de destino fallan cerradas. Web permite seleccionar la asignación propia; el destino sigue manual. Falta validación y RPO permanece cerrado.

La selección de asignación propia también está en móvil. La aprobación crea avisos internos neutrales para los responsables entrante y saliente; solo el entrante puede pedir detalle y se revalidan vínculo y asignación original. Migración 049 escrita sin aplicar; no se activa push ni recordatorio automático. El cierre de sesión usa refresh para revocar la sesión propia aun con access vencido; web/móvil limpian estado local y advierten si no se confirma revocación remota. Sin validar.

Se añadió confirmación explícita del propietario para recordatorios del responsable entrante, con preferencias generales y personalizadas deduplicadas y revalidación antes del commit; web/móvil muestran decisiones pendientes. Migración 050 escrita sin aplicar, sin despacho. Gestión de sesiones permite cerrar las otras sesiones con confirmación; edición civil recupera comprobantes incluso tras cierre posterior de la cita. Sin validar; RPO sigue cerrado.

Las asignaciones directas también generan confirmación pendiente de recordatorios y avisos internos neutrales; migración 051 escrita sin aplicar y sin despacho. Las citas civiles independientes permiten cambiar expresamente entre solo fecha y día completo; ocurrencias de serie siguen protegidas. Recuperación de cuenta revierte códigos y comprobantes si la sesión o desafío caducan antes del commit. Sin validar y con RPO cerrado.

Reautenticación para regenerar códigos admite reintento de inicio con clave en memoria y recibo sin contraseña ni OTP (migración 052). La decisión explícita de no crear recordatorios conserva historial sin reactivarlo (053). Eliminación TIMED con responsables presenta impacto y retira asignaciones auditadas; restauración no las reactiva (054). Migraciones escritas sin aplicar; sin pruebas, RPO cerrado.

Cancelación TIMED admite responsables no finalizados, conserva historial y cancela avisos pendientes bajo controles de solicitud y entrega. El propietario puede decidir conservar exactamente recordatorios vigentes (055); la misma sesión puede reabrir su desafío de recuperación tras volver a verificar contraseña (056). Migraciones sin aplicar y funcionalidad sin validar; RPO permanece cerrado.

La edición TIMED compartida revalida vínculos, crea acuses para la nueva revisión y exige confirmación antes de cancelar avisos obsoletos; su reprogramación no es automática. Nuevos avisos internos notifican al propietario de acuses y finalizaciones ajenas (migración 057). LOGIN contiene sesiones vencidas para liberar sus dispositivos push. Sin validar; RPO cerrado.
