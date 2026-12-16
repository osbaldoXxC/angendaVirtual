# Agenda Virtual · Ratificación documental del 15 de diciembre de 2026

**Decisión del propietario · Guatemala · base [c6dc180](https://github.com/osbaldoXxC/angendaVirtual/commit/c6dc180734d7b2d22c225fd29061d17e483fb94d)**

Se adoptan los bloques L, R, H1–H6 y el gobierno Git condicionado. Se mantienen V y X. **La programación requiere una orden posterior expresa.** Ningún ticket se ha reclamado o ejecutado por esta decisión. Su aplicación en otros equipos requerirá integrar la documentación en la rama de referencia. Esta revisión local no modifica GitHub.

La decisión incorpora las conclusiones de la revisión entregada en `00-Revision.md`, `01-Tablero.md`, `02-Autonomia.md`, `03-ADR-RPO.md`, `04-Evidencia.md`, `05-Matriz-por-bloque.md` y `Matriz-P001-P164.csv`. La precisión de H4 sustituye el extremo de la propuesta original. La [matriz actual](Matriz-P001-P164.csv) conserva el texto original, las líneas de referencia en la base, la clasificación anterior y la resolución vigente. Los documentos anteriores son antecedentes, sin necesidad de cargarlos para trabajar.

## Comparación y alcance

|Unidad|Antes|Después sobre los mismos 37|Con el ticket nuevo|
|---|---:|---:|---:|
|DONE históricos|16|16|16|
|TODO con reserva observada|3|3|3|
|TODO con corte parcial para la fase futura|0|15|15|
|BLOCKED sin corte propio|18|3|4|
|Total de filas|37|37|38|

Se habilita la **entrada parcial de 15 de 18 filas (83,33 %)**, conservando su bloqueo de integración hasta que se cumplan las dependencias. Ningún DONE nuevo. En el [tablero](../../TASKS.md) hay 18 TODO y 0 IN_PROGRESS registrados en esta base. La ocupación real la decide el lease. No inferir disponibilidad de una etiqueta. Son 27 módulos y 142 subtareas de origen. El ticket transversal T-032 y los hijos de ML06 no son módulos adicionales.

El 16 de diciembre de 2026 a las 01:59 UTC, correspondiente al día 15 en Guatemala, la consulta de la revisión anterior encontró T-009, T-015 y T-029 reservados con los PR #82, #83 y #81 en borrador. Los dos checks observados por PR habían pasado, sin revisión aprobada. Se observó el repositorio público y sin protección activa en main ni develop. No se consultó de nuevo el remoto en la ratificación. La información es histórica y se debe revalidar al retomar una fase autorizada.

### Preguntas, decisiones y evidencia

|Clasificación de la auditoría|Cantidad|Tratamiento vigente|
|---|---:|---|
|Confirmadas|7|Conservar contrato y verificar implementación.|
|Resueltas posteriormente|17|Usar decisión posterior en el alcance resuelto.|
|Duplicadas|25|Remitir a los IDs indicados, sin consulta repetida.|
|Obsoletas|2|P118 y P121 dejan de exigir doble revisión o consenso.|
|Técnicas delegables|13|Delegadas por L con evidencia.|
|Propuestas|47|Adoptadas con las reservas de alcance de H5, V y X descritas debajo.|
|Implementación pendiente|11|Mantener prueba de salida, incluido el nuevo T-032 para P158.|
|Evidencia pendiente|27|Obtener la medición o prueba indicada antes de cerrar la etapa.|
|Validación humana|6|P162 resuelta como política Git condicionada. Las otras cinco conservan intervención humana.|
|Exclusivas de producción|9|Bloquear solo la operación real afectada.|

**60 puntos tratados en bloque.** Los 13 delegados son P31, P34, P52, P55, P75, P79, P83, P87, P90, P98, P104, P108, P144. Las 47 propuestas se distribuyen así. La decisión G sobre P162 se contabiliza aparte. La aprobación de una solución documental no acredita implementación, una métrica ni consentimiento operativo.

|Bloque|Propuestas adoptadas|Alcance de la decisión|
|---|---|---|
|H1|P1, P2, P3, P15, P16, P30, P33, P35, P36, P38, P39, P41, P147|Agenda, estados, vínculos, catálogos y búsqueda.|
|H2|P7, P18, P21, P22, P25, P26, P29, P32|Tiempo civil, recurrencias, avisos y resolución de cruces.|
|H3|P28, P85, P141|Preferencias, idiomas y navegación adaptable.|
|H4|P23, P24, P148|Ventana corregida, revalidación y conflictos.|
|H5|P17, P46, P65|Diseño de invitaciones, APPROVAL y retención. Habilitación sensible pendiente.|
|H6|P40, P42, P43, P45, P48, P88, P123, P126, P131, P132, P133, P136, P137|Diálogo, audio, contexto, entrenamiento local y privacidad.|
|L|P91|Procedimiento local de revisión de dependencias.|
|V|P100|Método de gestión de hallazgos. Plazos y retención de informes por validar.|
|X|P58, P119|Diseño de estado y registro. Ningún acceso real a S3, promoción o limpieza.|

Para las demás preguntas consultar el [índice de resolución](PREGUNTAS.md) y la condición concreta en la matriz. Las referencias V01–V05 corresponden a las cinco fuentes del [índice vigente](../vigente/INDICE.md). Los nombres abreviados de evidencia se localizan en docs/operacion, los contratos HTTP en docs/backend y los módulos TypeScript en apps/backend/src de la base indicada.

## Autonomía local

Dentro de una fase autorizada y una tarea elegible, el ejecutor decide sin consultar cada detalle reversible. Puede elegir estructuras y algoritmos, comparar parámetros experimentales y versiones, dividir unidades, registrar rutas, trabajar en ramas y commits locales, actualizar documentación proporcional y usar pruebas ficticias aisladas. La autorización no permite rebajar seguridad, cambiar arquitectura, producto o AP ni decidir unilateralmente umbrales finales.

1. Antes de dividir, registrar ID, unidad, insumos, exclusiones, rutas concretas, escritor único, prueba, dependencias diferidas y criterio del padre. Si se reclama como hijo independiente, usar ID completo y reserva propia. Conservar un PR de integración por módulo. La coordinación de TASKS es serial.
2. Se permiten los archivos internos necesarios para la unidad, sus pruebas y fixtures propios. Enumerar las ampliaciones en el ticket antes de editar. Las rutas compartidas requieren alcance explícito y reserva de contrato. Seguridad exige ticket propio. Cambios ajenos o sin aislamiento se detienen en ese paso.
3. Para dependencia local del stack aprobado, justificar necesidad, origen y mantenimiento. Revisar licencia de paquete y activos, integridad, scripts, árbol transitivo, vulnerabilidades, compatibilidad nativa, arquitectura y consecuencias sobre consumidores. Preparar ADR si lo requiere la ficha. Si falla el análisis, no instalar. No cambiar stack o permisos por inferencia.
4. Registrar manifiesto y lock autorizados, usar versiones estables exactas, instalación local aislada y reproducibilidad congelada en CI. Conservar Node 24, pnpm workspaces y herramientas separadas para Python y Terraform. Revisar diferencias y reversión. Repetir auditoría cada 15 días y ante críticas. Skills externas solo por necesidad, tras revisión y autorización específica.
5. Registrar SHA, entorno, método, entradas ficticias, resultados y límites. Los experimentos ML locales conservan procedencia, particiones, semillas y reserva independiente. Entrenar solo en train y calibrar solo en validación. Sin transferencia, audio persistente ni activación de modelos.
6. Tras habilitar ejecución, cumplir las verificaciones de tarea, el hook antes de cada push y las campañas del módulo. Sin prueba ejecutada no declarar éxito. Las restricciones de esta fase prevalecen. Las pruebas funcionales de esta ratificación constan como **NO EJECUTADO**.

## Contratos que gobiernan la fase futura

- **H1.** Restaurar como privada por el dueño antes de purga. Pendiente si futura y no realizada, conservar historia y terminales en los demás casos. Sin restaurar accesos, acuses, asignaciones o avisos. Reapertura auditada. Al privatizar cancelar solicitudes y conservar historial. Solo el autor vigente modifica sus comentarios. Normalizar NFC y espacios exteriores, comparar nombres por dueño sin distinguir mayúsculas, reutilizar retirados con ID nuevo. Mantener las diferencias de rol entre categorías y modalidades. AND entre tipos, OR interno. HTTPS por acción explícita, E.164 solo inequívoco. Sin adjuntos o exportación en MVP.
- **H2.** Preservar fecha civil y zona de la cita. Preferencia por dispositivo y decisión DST explícita. Expandir por ventanas, recuperar día nominal incluso 29/02 y deduplicar antes de contar. Conservar iniciadas o realizadas. Los recordatorios sin hora utilizan el ancla individual. Confirmar nuevos avisos y registrar vencidos sin reenvío. Medir límites de expansión.
- **H3.** Web en memoria. Móvil por instalación y protección según sensibilidad. Idiomas es-MX y en-US. Avisos por instalación consentida y correo según la operación con es-MX de reserva. Acreditar soporte en equipos y navegadores correspondientes.
- **H4.** En zona efectiva, incluir por solapamiento los 30 días anteriores, hoy y los 90 días posteriores completos. Usar [inicio civil de hoy−30, inicio civil de hoy+91), con 121 fechas, sin sumar horas UTC. Incluir el día +90 completo y excluir el inicio del +91. Una cita que acaba justo en el inicio de la ventana no se solapa. Mantener 168 h máximas desde validación de servidor, independientes del calendario. Ante reloj incierto bloquear. Cifrar, revalidar y purgar al vencer, cerrar sesión o perder acceso. Resolver conflictos manualmente. El desbloqueo local no renueva el permiso. La reinstalación no restaura autorizaciones. Comparar campos en conflicto y conservar solo borradores autorizados hasta resolución o vencimiento. Los lotes idempotentes se revalidan operación por operación.
- **H5.** Separar registro, LOGIN y APPROVAL. Emitir códigos de recuperación por acción explícita autenticada tras el primer LOGIN. Consumo transaccional individual y sin prueba transferible. Mantener plazos por clase de dato. Los mecanismos excepcionales y de eliminación conservan sus salvaguardas.
- **H6.** Una conversación activa por sesión sin reutilizar contexto vencido. Hasta cinco instrucciones ordenadas y confirmación individual de mutaciones. Audio máximo de 10 000 000 bytes y 60 s en RAM. Preferir feedback agregado. Comparar equidad, Redis/Lua, Vosk, Piper y ONNX sin convertir candidatos en selecciones finales.
- **R.** [T-032 y ADR de autoridad durable](../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md) separan pruebas, desarrollo y producción. I01.04 aporta evidencia de copias y WAL. Verificar generación, entorno, revocación y vigencia hasta el commit. Sin protección verificable, denegar escrituras ordinarias. Los parámetros propuestos siguen sujetos a ensayo.
- **G.** Aplicar [Git Flow](GIT-FLOW.md) y [ORQUESTA](ORQUESTA.md). G1 cubre consulta, G2 creación de reservas y G3 push normal y PR bajo sus condiciones. La ratificación original condicionaba las escrituras a la visibilidad privada. Una instrucción posterior del propietario del 2026-12-15 retiró esa condición. Rigen los demás controles de G1–G3, incluidos identidad y permisos del remoto, reserva y verificación. G4 está suspendida hasta acreditar todas sus condiciones. Liberar leases sigue siendo una propuesta.

## Programación parcial y dependencias conservadas

Tras la orden, contrastar base, disponibilidad y rutas en [TASKS](../../TASKS.md). El [plan](PLAN-MAESTRO.md) y las fichas conservan las pruebas de cierre. Ninguna integración se libera mediante un doble de prueba.

|Ticket|Unidad aislada|Dependencia pendiente para integrar|
|---|---|---|
|T-010 · A05-T|01/03 · Calendario civil, zona y expansión acotada en funciones puras|T-009|
|T-011 · A06|05 · Clasificar vencimiento y destinatarios de avisos ficticios sin despacho|T-009, T-010|
|T-012 · A07|01/05 · Claves de caché por identidad y matriz de degradación sin Redis real|T-011|
|T-013 · W01|02/05 · Tokens, i18n y navegación adaptable con estado en memoria|T-009|
|T-014 · W02|01/05 · Estados vacíos, denegados y de error de bandeja con fixtures|T-013, T-011, T-012|
|T-016 · M02|02/03 · Panel de consentimiento y estados de aviso sin registrar token|T-015, T-011, T-012|
|T-017 · S01|02/04 · Política pura de vencimiento y ventana con tiempo inyectado en pruebas|T-016, T-012|
|T-018 · S02|04 · Comparación por campo y propuestas manuales en memoria ficticia|T-017, T-011|
|T-023 · ML05|01/02 · Interpretar expresiones españolas con reloj fijo y catálogo ML01|T-010|
|T-024a · ML06|01/02 · Preparar comparación OOD y calibración preliminar no temporal con validación T-022|T-023|
|T-025 · ML07|04 · Validar esquema local de manifiesto y digest con artefacto ficticio|T-024|
|T-026 · ML08|01/03 · Simular política de equidad y cuotas, sin crear cola activa|T-025, T-011, T-012|
|T-027 · ML09|04 · Admisión y limpieza de flujos de bytes sintéticos sin micrófono|T-015|
|T-028 · ML10|03/06 · Filtro de voz y retorno a texto sin sintetizador|T-026, T-027|
|T-030 · I02|02 · Fixtures para agregación y trazabilidad AP763 sin certificar cobertura|T-029, T-014, T-016, T-018, T-028|

T-024 espera T-023, los dos hijos y los gates de ML06. T-024b exige además la propuesta de T-024a incorporada e identificada por SHA. T-031 conserva T-030 y G13, aunque ya tiene ruta de informe. T-032 espera el contrato local de I01.04. Las escrituras de negocio mantienen su dependencia transversal de protección RPO. El acceso a AWS no es requisito para validar la cadena ficticia local.

## Intervenciones humanas

Esta es la lista consolidada. Reunir por etapa los datos pendientes y evitar volver a preguntar lo ratificado. Los resultados de pruebas se adjuntan cuando existan. No solicitar que el propietario elija parámetros técnicos ordinarios.

|Momento|Decisión pendiente|Solución recomendada|
|---|---|---|
|Antes de ejecutar|Orden expresa para iniciar programación.|Abrir la fase futura por alcance y comprobar la versión vigente de las reglas en ambas máquinas.|
|Antes de fusionar|Autorización específica para configurar las protecciones de ramas. P161/162 y la decisión posterior del propietario fijan la política.|Conservar el acceso de las máquinas y verificar la efectividad de las reglas descritas en Git Flow. Exigir protección, CI, revisión independiente sobre el SHA final y gates aplicables.|
|Antes de eliminar reservas|Aprobar o diferir el procedimiento para leases propios.|Adoptar la propuesta de ORQUESTA solo cuando pueda demostrarse continuidad del mismo reclamo, incluso si se recrea el mismo SHA. Hasta entonces resolver cada eliminación por separado.|
|Antes de recuperación excepcional y eliminación de cuenta|P149 y P152. Operador, prueba de identidad, canal, plazos, conservación y derechos cruzados.|Canal independiente, doble comprobación de excepciones y registro mínimo. Reautenticar, aislar relaciones ajenas y reconciliar bajas. Mantener deshabilitado lo no cubierto.|
|Validación de calidad, seguridad y clientes|P93, P95, P100, P140–142 y gates aplicables. Soporte, SLO, criterios de aceptación, plazo de corrección y retención de informes.|Presentar una sola matriz con evidencia física, accesibilidad y mediciones por operación. Exigir resolución de altas y críticas reales antes de publicar.|
|Antes de cerrar ML06 y seleccionar modelos|P112, P126 y P163. AP1218, umbrales de rechazo, calibración, incertidumbre y criterios por riesgo.|Revisión selectiva del propietario, informe de validación versionado y aprobación ML06.04 antes de abrir test y holdout. Registrar resultado, sin activación automática.|
|Antes de datos reales|P6, P137 y P151. Dictamen, riesgo del correo, destinatarios y controles de privacidad.|Acreditar finalidad, retención, roles, acceso mínimo y revisión jurídica. Priorizar agregados de feedback. Obtener autorización explícita para datos reales.|
|Antes de infraestructura real|P155–160, P58, P59 y P67. Dominio existente, web, API, remitente, responsables y suplente, detector, presupuesto y admisión.|Verificar titularidad, designar operadores separados, validar carga de diez usuarios y costo mensual máximo de 18 USD incluidos impuestos y pruebas. Autorizar por separado terceros, IAM, DNS, secretos, pruebas facturables y apply.|
|Antes de entregar o recuperar|P128 y P159. Alternativas de activación, restauración, borrado, imágenes, versiones y despliegue.|Conservar versión previa si falta margen de RAM del 20 %. Exigir digest, respaldo, ensayo de retorno, reconciliación, ventana y autorización por acto. Promoción a main y publicación permanecen independientes.|

**Exclusivos de producción en la clasificación inicial** — P6, P56, P59, P66, P67, P116, P151, P155, P156. La revisión jurídica también antecede a cualquier tratamiento real fuera de producción. Otros puntos mixtos retienen condiciones solo al cruzar su frontera operativa. Las verificaciones físicas, AP1218 y los ensayos RPO no se dan por realizados.

## Archivos documentales de esta ratificación

68 archivos en total. Se conservan las siete entregas previas fuera del árbol y el registro original de las preguntas dentro de PREGUNTAS. Las rutas se listan desde la raíz.

- **Raíz (2)** — `AGENTS.md`, `TASKS.md`.
- **Gobierno (9)** — `docs/gobierno/CONTINUIDAD-AUTONOMA.md`, `docs/gobierno/DECISIONES.md`, `docs/gobierno/GIT-FLOW.md`, `docs/gobierno/Matriz-P001-P164.csv`, `docs/gobierno/ORQUESTA.md`, `docs/gobierno/PENDIENTES-POR-GATE.md`, `docs/gobierno/PLAN-MAESTRO.md`, `docs/gobierno/PREGUNTAS.md`, `docs/gobierno/RATIFICACION-2026-12-15.md`.
- **Fichas (27)** — `docs/gobierno/tareas/A01.md`, `docs/gobierno/tareas/A02.md`, `docs/gobierno/tareas/A03.md`, `docs/gobierno/tareas/A04.md`, `docs/gobierno/tareas/A05-T.md`, `docs/gobierno/tareas/A05.md`, `docs/gobierno/tareas/A06.md`, `docs/gobierno/tareas/A07.md`, `docs/gobierno/tareas/I01.md`, `docs/gobierno/tareas/I02.md`, `docs/gobierno/tareas/I03.md`, `docs/gobierno/tareas/M01.md`, `docs/gobierno/tareas/M02.md`, `docs/gobierno/tareas/ML01.md`, `docs/gobierno/tareas/ML02.md`, `docs/gobierno/tareas/ML03.md`, `docs/gobierno/tareas/ML04.md`, `docs/gobierno/tareas/ML05.md`, `docs/gobierno/tareas/ML06.md`, `docs/gobierno/tareas/ML07.md`, `docs/gobierno/tareas/ML08.md`, `docs/gobierno/tareas/ML09.md`, `docs/gobierno/tareas/ML10.md`, `docs/gobierno/tareas/S01.md`, `docs/gobierno/tareas/S02.md`, `docs/gobierno/tareas/W01.md`, `docs/gobierno/tareas/W02.md`.
- **Vigencia (6)** — `docs/vigente/01-DOMINIO-Y-DATOS.md`, `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md`, `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md`, `docs/vigente/04-ML-VOZ-Y-CONTEXTO.md`, `docs/vigente/05-AWS-Y-OPERACION.md`, `docs/vigente/INDICE.md`.
- **ADR y contratos (24)** — `docs/arquitectura/09-OFFLINE-CIFRADO.md`, `docs/arquitectura/12-IDIOMAS-COBERTURA-Y-DEPENDENCIAS.md`, `docs/arquitectura/15-COLA-NLU-STT-Y-GATES.md`, `docs/arquitectura/17-POLLING-RESILIENCIA-Y-AUDIO.md`, `docs/arquitectura/CIFRADO-OFFLINE.md`, `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`, `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`, `docs/backend/CONTRATO-API.md`, `docs/backend/CONTRATO-REGISTRO.md`, `docs/backend/ELIMINACION-LOGICA.md`, `docs/backend/PRIVATIZACION-Y-COMENTARIOS.md`, `docs/decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md`, `docs/ml/ACUERDO-CONTEXTO-Y-MARGEN-RAM.md`, `docs/ml/ANOTACION-DATASET.md`, `docs/ml/CONTRATO-SEMANTICO.md`, `docs/ml/TTS-LOCAL-TITULOS-Y-RETENCION-FEEDBACK.md`, `docs/ml/VOZ-Y-DIALOGO.md`, `docs/operacion/CONSOLIDACION-INFRAESTRUCTURA-Y-OPERACION.md`, `docs/operacion/TERRAFORM-Y-RESPALDOS.md`, `docs/producto/CATEGORIAS-BUSQUEDA-Y-DISPONIBILIDAD.md`, `docs/producto/EXPO-PUSH-Y-RECORDATORIOS.md`, `docs/producto/FINALIZACION-Y-REVOCACION.md`, `docs/producto/SISTEMA-VISUAL-Y-NAVEGACION.md`, `docs/producto/TEMPORAL-Y-RECURRENCIAS.md`.
