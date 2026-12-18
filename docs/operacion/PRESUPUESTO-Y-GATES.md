# Presupuesto y puertas de aprovisionamiento — v1.25

> Consulta v2.0: `docs/vigente/05-AWS-Y-OPERACION.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.


- Límite mensual AWS confirmado: 18 USD. No es estimación ni autorización de contratar. Inventariar EC2, EBS, IPv4 si aplica, S3, CloudFront, backups, DNS, logs y transferencia; calcular región/horas/tráfico/retención/capacidad con tarifas vigentes tras definir entradas. Medir API+DB+STT+NLU simultáneos. Registrar total AWS recurrente y escenarios de variación, impuestos AWS y pruebas temporales incluidos en el total máximo 18 USD; costos de terceros (Resend, dominio si externo) por separado y sujetos a aprobación independiente; importes y divisa reales pendientes (v1.52). Si no cabe, detener aprovisionamiento y ofrecer alternativas para aprobación sin degradar seguridad, backups ni disponibilidad por inferencia. AWS Budgets/alertas no son garantía de corte de cargos. Región us-east-1, ARM Graviton sujeto a compatibilidad y operación 24/7 confirmadas v1.26; EBS gp3 inicial 20 GB ampliables, evaluación de t4g.small (2 GB RAM), retención de respaldos 30 días y RPO objetivo máximo 1 h confirmados v1.27; Alertas presupuestarias 80/90/100% confirmadas v1.28; SKU definitivo, umbrales técnicos de alarma, validación del RTO máximo 8 h y pruebas que condicionan aceptación de instancia única (v1.52) pendientes.

## Plantilla de evaluación (sin tarifas inventadas)

| Partida | Entrada por confirmar | Costo USD/mes |
|---|---|---|
| EC2 | us-east-1, ARM Graviton condicionado, 24/7; tipo y créditos pendientes | Pendiente |
| EBS | gp3 inicial 20 GB ampliables; dos volúmenes de 10 GB (sistema y datos) confirmados v1.28; IOPS/throughput y costo pendientes | Pendiente de costo |
| IPv4 | Horas y necesidad | Pendiente |
| Backups | Cada 24 h, retención 30 días, RPO objetivo 1 h mediante recuperación complementaria; GB, destino, costo y restauración pendientes | Pendiente de costo |
| S3 y CloudFront | GB, solicitudes y transferencia | Pendiente |
| DNS, logs, otros AWS | Uso y configuración | Pendiente |
| Impuestos AWS y pruebas temporales | Incluir sin duplicar partidas | Pendiente |
| **Total AWS** | Suma de partidas incluyendo impuestos y pruebas, sin asumir créditos | Pendiente |
| **Límite AWS** | Confirmado | **18** |

Registrar por separado costos no AWS. No basar viabilidad de producción en créditos promocionales. Medir latencia, memoria pico, CPU, I/O y concurrencia STT/NLU/API/DB; no habilitar despliegue si excede límite o falta evidencia de seguridad/capacidad. Alternativas de reducción requieren aprobación y no deben suprimir backups, cifrado, sesiones ni permisos.

## Actualización v1.26 — decisiones vigentes
- Región AWS primaria us-east-1 (Virginia), hasta 10 usuarios iniciales, servicio operativo 24 horas × 7 días, EC2 ARM Graviton sujeto a compatibilidad, respaldos PostgreSQL cada 24 horas, IaC Terraform: CONFIRMADOS por el usuario. Presupuesto máximo AWS 18 USD/mes sigue vigente. Operación continua no equivale a SLA de 100%; una EC2 es un punto único de fallo.
- No contratar, ejecutar `terraform apply`, cambiar a x86, apagar por horario, reducir frecuencia de backup ni ampliar arquitectura/presupuesto sin aprobación expresa. Si ARM o capacidad/costo no cumplen, presentar evidencia y alternativas. Hasta 10 usuarios es escenario inicial; nueva evaluación de capacidad y costo antes de superar 10 (v1.52). No equivale a sesiones ni simultaneidad.
- Referencia operativa: `docs/operacion/TERRAFORM-Y-RESPALDOS.md`. SKU definitivo tras evaluar t4g.small, nombres exactos de los subdominios, validación del RTO máximo 8 h, implementación de cola NLU/STT (1 activa global, 20 pendientes, espera máxima 60 s y equidad por usuario confirmadas), SLO cuantitativos tras benchmarking, detalle de implementación del backend de estado S3 y costos reales siguen pendientes; RPO objetivo máximo 1 h y retención de respaldos 30 días confirmados v1.27.

## Actualización v1.27 — decisiones vigentes
- D07/D16: EBS gp3 cifrado inicial 20 GB ampliables; respaldos PostgreSQL cada 24 h con retención 30 días; objetivo RPO máximo 1 h con recuperación complementaria; evaluar EC2 t4g.small (2 GB RAM) ARM, sin aprobar SKU definitivo; staging local Docker y pruebas temporales AWS solo con autorización específica. RTO objetivo máximo 8 h confirmado v1.52; validación pendiente.
- Mantener us-east-1, hasta 10 usuarios iniciales, 24/7, Terraform y tope AWS 18 USD/mes. Backup diario no satisface por sí solo RPO 1 h. Evaluar copia base + archivado WAL externo y PITR como candidato (no implementado ni seleccionado); demostrar recuperabilidad, cadena íntegra, vencimiento de copias, restauración y reconciliación de revocaciones/borrados. No inventar garantía de RPO/RTO.
- No contratar ni ampliar EBS, aplicar Terraform ni iniciar pruebas AWS sin autorización y estimación completa. Si 2 GB/20 GB no bastan o el costo excede 18 USD, detener y presentar alternativas; no degradar seguridad, retención ni disponibilidad. Ver `docs/operacion/RECUPERACION-PUNTUAL-Y-STAGING.md`.

## Actualización v1.28 — decisiones vigentes
- D07/D16 (v1.28): evaluar pgBackRest para backup base/WAL con repositorio S3 privado cifrado; herramienta definitiva sujeta a compatibilidad ARM, capacidad, recuperación verificada y presupuesto. Retención 30 días, backup diario, RPO objetivo máximo 1 h y ensayo aislado cada 15 días; RTO objetivo máximo 8 h confirmado v1.52; validación pendiente.
- Dominio: usar subdominio de dominio existente, subdominios web/API independientes confirmados v1.29; nombres exactos y detalles DNS/TLS pendientes. Terraform: estado remoto S3 privado cifrado, versionado y con bloqueo; mecanismo compatible, bootstrap y permisos pendientes. Separar el estado, backups y frontend por controles de acceso; no publicar ni almacenar secretos en Git.
- EBS gp3 cifrado: 10 GB sistema + 10 GB datos, total inicial 20 GB ampliables solo con autorización. Validar montajes, crecimiento, WAL y espacio de Docker/modelos; si insuficiente, detener y proponer alternativa sin cambiar tamaño por inferencia.
- Presupuesto AWS 18 USD/mes: alertas al 80%, 90% y 100% (14.40, 16.20 y 18.00 USD de referencia); no son un corte automático ni garantía de gasto máximo. Alcance AWS con impuestos/pruebas confirmado v1.52; canal, configuración y respuesta operativa detallada pendientes. Mantener us-east-1, 24/7, hasta 10 usuarios iniciales, t4g.small candidata, staging Docker local y pruebas AWS temporales autorizadas. No contratar, cambiar DNS, aplicar Terraform ni desplegar sin aprobación. Ver `docs/operacion/ESTADO-DNS-Y-RESILIENCIA.md`.

## Actualización v1.29 — decisiones vigentes
- Web y API en subdominios independientes del dominio existente (v1.29); nombres exactos pendientes. HTTPS para ambos, CORS de origen explícito, cookies host-only API HttpOnly/Secure, CSRF y validación de sesión; detalles de entrada API, DNS/TLS y configuración final pendientes. No asumir una segunda distribución CloudFront ni costo adicional autorizado.
- GitHub Actions solo pruebas y gates de calidad, despliegue completamente manual previa autorización. No workflows de deploy (incluido workflow_dispatch), no credenciales AWS de producción en CI, no aplicar Terraform, publicar imágenes/frontend ni ejecutar migraciones de producción desde CI. Monorepo confirmado v1.30; identidad/ruta del repositorio privado existente (v1.53), runner, AMI concreta y procedimiento manual pendientes.
- EC2 Ubuntu Server 24.04 LTS ARM64; verificar AMI oficial/compatibilidad y recursos t4g.small candidata, dos volúmenes gp3 de 10 GB, us-east-1, 24/7. CloudWatch básico y healthchecks internos sujetos a presupuesto AWS 18 USD/mes; logs operativos 15 días, sin secretos ni datos jurídicos. Umbrales técnicos y destinatarios pendientes; alertas técnicas por Resend y healthchecks cada 5 minutos confirmados v1.30; no alterar retención de auditoría (365 días), historial NLU (30 días) ni respaldos (30 días). RTO objetivo máximo 8 h confirmado v1.52; validación pendiente. Ver `docs/operacion/ENTREGA-MANUAL-Y-OBSERVABILIDAD.md`.

## Actualización v1.30 — decisiones vigentes
- Monorepo confirmado: web, móvil, backend, ML, infraestructura y paquetes compartidos. Mantener fronteras entre módulos, artefactos independientes y contratos versionados; pnpm y workspaces nativos sin orquestador adicional, repositorio privado confirmados v1.31; rutas y versiones concretas pendientes.
- GitHub Container Registry (GHCR) privado con publicación manual autorizada de imágenes Docker. Usar digest inmutable verificado y credenciales de mínimo privilegio; no publicar desde GitHub Actions ni otorgar acceso de producción al CI. Conservar últimas 3 versiones estables y proteger versión activa (v1.31); identidad de lectura EC2, nombres, firma/provenance y mecanismo de limpieza pendientes. Incluir costo/transferencia y compatibilidad linux/arm64 en gate; no contratar ni publicar sin autorización.
- Alertas técnicas por correo mediante Resend; healthchecks internos cada 5 minutos. Definir umbrales, destinatarios, deduplicación, escalamiento y recuperación; no incluir datos privados ni OTP. Si EC2 o Resend falla, evaluar detector emisor independiente y evidenciar limitaciones; no presumir entrega garantizada. CloudWatch básico sujeto al presupuesto AWS 18 USD; alertas presupuestarias siguen 80/90/100, su canal específico pendiente. validación del RTO máximo 8 h (v1.52), subdominios exactos y demás decisiones no contestadas permanecen pendientes. Ver `docs/operacion/RETENCION-Y-MONOREPO.md`.

## Actualización v1.31 — decisiones vigentes
- GHCR privado: conservar las últimas 3 versiones estables y proteger la versión activa aunque no forme parte de las tres. Proteger también los digests referenciados por rollback autorizado o despliegue en curso hasta liberar la referencia; no borrar una imagen requerida por inferencia. Identificar estabilidad mediante release/evidencia aprobada, no fecha de subida ni tag mutable; retención por servicio/artefacto como diseño candidato pendiente de definición precisa. Limpiar únicamente mediante procedimiento manual autorizado, inventario y dry-run, comprobación de digests activos/protegidos inmediatamente antes de borrar; sin CI de publicación o cleanup ni credenciales de producción. Política de imágenes no estables, período de gracia, alcance multiimagen, firma/atestación y criterios de release estable pendientes. Mantener presupuesto AWS de 18 USD/mes y evaluar costos de GHCR por separado, sin asumir gratuidad.

## Actualización v1.37 — decisiones vigentes
- Rendimiento API: determinar objetivos cuantitativos mediante benchmarking por tipo de operación, no fijar p95 arbitrario. Medir lecturas (incluidas 200/304), búsquedas, mutaciones, aprobaciones, refresh y sincronización, con datos sintéticos y perfiles realistas para hasta 10 usuarios iniciales; distinguir latencia extremo a extremo, tiempo servidor, p50/p95/p99, throughput, errores, CPU/RAM, I/O, DB/Redis, créditos CPU y costos. Medir NLU/STT por separado (espera en cola, procesamiento y tiempo total) y agenda manual con carga mixta, respaldos y workers. Grafana k6 confirmado para pruebas de carga; escenarios, versiones exactas tras auditoría, volumen, duración, calentamiento, criterios numéricos y procedimiento de aprobación pendientes. Comparar staging Docker local y pruebas temporales AWS solo autorizadas; no extrapolar resultados locales a t4g.small ni declarar suficiencia de 18 USD sin evidencia.
- NLU/STT autoalojados EC2: máximo una operación activa global de procesamiento entre ambos (no una por usuario, propietario, proceso o servicio), con cola acotada. Un comando de voz puede ejecutar STT y NLU secuencialmente sin ocupar dos plazas ni provocar interbloqueo; las confirmaciones humanas, espera OTP y diálogo no retienen un trabajador activo. Diseñar admisión atómica, control entre réplicas/workers, cancelación y recuperación de tarea, aislamiento por cuenta/propietario/sesión, revalidación al iniciar y antes de responder/confirmar, liberación segura ante error, revocación/expiración, rechazo explícito ante saturación sin reintentos infinitos ni mutaciones implícitas. No filtrar datos ni tamaño/actividad de otras cuentas mediante el estado de cola. Priorizar continuidad de API manual mediante aislamiento de recursos; cola nunca ilimitada. Capacidad global de 20 solicitudes pendientes (excluye la activa), espera máxima en cola de 60 s, equidad por usuario y cancelación segura confirmadas v1.38. v1.39: 5 pendientes por usuario, máximo 60 s de ejecución activa, descarte al reiniciar, coordinador propio Redis sujeto a atomicidad y polling adaptativo TanStack Query. Algoritmo equitativo por benchmarking, formato de estado/rechazo y detalles de implementación pendientes. Propuestas NLU 5 min desde su emisión, no extender por cola; audio máximo 60 s y eliminación inmediata tras transcripción (limpiar también si falla/cancela); no guardar audio en historial. No afirmar rendimiento o seguridad demostrados.

## Actualización v1.38 — decisiones vigentes
- Cola NLU/STT: máximo 20 solicitudes pendientes globales, además de una única operación activa global compartida entre STT y NLU. El total máximo admitido simultáneamente es 21 (20 en espera + 1 en ejecución). No multiplicar cupos por usuario, propietario, servicio o proceso. Admisión y promoción atómicas, incluyendo concurrencia de workers y eliminación de vencidas; rechazo explícito al alcanzar capacidad, sin mutación ni reintentos ilimitados. La espera máxima es 60 segundos desde la admisión en cola, según reloj del servidor; al alcanzar el límite sin haber comenzado, vencer la solicitud, liberar su cupo, descartar sus datos temporales e impedir ejecución posterior. No reiniciar espera por reconexión o retry; una nueva solicitud expresa sigue su propio ciclo y controles de admisión. No confundir con duración de grabación, límite de 60 s de ejecución activa (v1.39) o vigencia de propuesta NLU de 5 min desde emisión. No prometer respuesta completa en 60 s. Medir y probar fronteras, reinicio y carreras de expiración/promoción.
- Orden equitativo por identidad de usuario autenticado, incluso si utiliza varias sesiones o agendas; evitar monopolización con oportunidad de servicio para usuarios elegibles. No autorizar acceso cruzado ni exponer identidad, contenido, posición global o actividad de otros usuarios. Comparar algoritmos equitativos mediante benchmarking (Round Robin es solo candidato); 5 pendientes por usuario, coordinador propio Redis confirmados v1.39; política intrausuario, reingreso, detalles de atomicidad y criterio medible de equidad pendientes. Revalidar sesión, permisos y versiones al ejecutar y antes de entregar resultados; ninguna inferencia ejecuta mutaciones sin confirmación y autorización vigentes. Mantener agenda manual operativa y medir saturación en t4g.small candidata.
- Cancelación: permitir a quien originó la solicitud y está autorizado cancelar pendientes y solicitar cancelación de activas cuando sea técnicamente seguro, con comprobación de pertenencia y estado actual. Cancelar pendientes de manera atómica para que nunca inicien después; ante carrera con despacho, aplicar regla de activa. Cancelar activas mediante señal cooperativa o mecanismo seguro evaluado; no liberar plaza hasta que el trabajo haya terminado efectivamente, ni matar procesos compartidos de modo inseguro. Si no puede interrumpirse de forma segura, informar y suprimir entrega de resultados/propuestas cancelados; no declarar cancelación efectiva mientras haya trabajo activo. Limpiar audio/temporales al cancelar, vencer o fallar; no persistir audio en historial ni logs. La cancelación no revierte una mutación previamente confirmada/comprometida; distinguir los flujos. v1.39: máximo activo de 60 s; descartar solicitudes interrumpidas al reiniciar y exigir nuevo comando; coordinador propio Redis y polling adaptativo. Contrato exacto de estados/códigos, mecanismo seguro de interrupción y limpieza, detalles de coordinación y algoritmo de equidad siguen pendientes. No persistir ni reproducir comandos de voz offline.

## Actualización v1.39 — decisiones vigentes
- Confirmado v1.39: máximo 5 solicitudes pendientes por cuenta autenticada (agregar todas sus sesiones y agendas), 20 pendientes globales y 1 activa global compartida NLU/STT. La activa no cuenta como pendiente; nunca exceder los límites bajo admisiones concurrentes, cancelación, expiración, caída o promoción. Una solicitud por encima de cualquier cuota se rechaza explícitamente sin ocupar recursos de procesamiento ni crear mutaciones. No usar múltiples sesiones, roles o propietarios para evadir cuotas. Espera máxima 60 s desde admisión, no reiniciar al consultar estado, reconectar o reintentar.
- Comparar algoritmos equitativos mediante benchmarking antes de elegir; Round Robin y otras alternativas son candidatos, no seleccionados. Medir espera por usuario, oportunidad de servicio, expiraciones, rendimiento, consumo RAM/CPU, comportamiento con audio/texto y usuarios que saturan su cuota; usar escenarios reproducibles de hasta 10 usuarios iniciales, sin datos reales. Definir orden intrausuario, métricas/umbrales de equidad y criterio de selección mediante evidencia. No garantizar ausencia de espera ni adoptar un algoritmo por inferencia.
- Máximo 60 s de procesamiento activo desde el inicio efectivo medido por servidor; distinto de los 60 s de espera, los 60 s de captura de audio y los 5 min de vigencia de propuestas. STT y NLU de un mismo trabajo comparten el presupuesto activo, no dos cupos ni reinicio automático del reloj al cambiar de etapa. Al vencer, marcar timeout y suprimir resultados/propuestas tardíos; interrumpir solo mediante mecanismo seguro evaluado. No liberar plaza ni iniciar otro trabajo mientras el anterior siga ejecutándose. Si no es posible detenerlo con seguridad, mantener admisión/ejecución protegida, recuperar el worker de forma controlada y registrar incidente sin contenido privado. No afirmar que cumple el límite físico hasta probar interrupción segura. La confirmación humana y OTP no ocupan la plaza activa. No extender vigencia de propuestas ni revertir mutaciones ya comprometidas.
- Coordinación propia sobre Redis existente, sujeta a pruebas de atomicidad; no introducir BullMQ ni otra cola sin nueva autorización. Separar espacio de claves de la cola de la caché, proteger acceso y limitar tamaño/TTL sin depender de políticas de expulsión para mantener invariantes. Diseñar admisión, conteos, transición/expiración, cancelación, adquisición y liberación de plaza como operaciones atómicas; v1.40: evaluar scripts Lua de Redis mediante pruebas de atomicidad; selección definitiva y diseño pendientes. Usar identidad de trabajo y generación de ejecución para impedir resultados de workers obsoletos; mecanismo concreto de fencing, locks/leases, reloj y recuperación de plaza pendiente. Ante pérdida de Redis, inconsistencias o worker no confirmado como detenido, fallar cerrado para NLU/STT, no despachar ni inventar cupos; evaluar degradación manual por operación sin omitir seguridad (v1.40), sin garantizar disponibilidad no probada. No tratar Redis como fuente de verdad de citas o autorizaciones. Validar con concurrencia real, carreras, reinicios, fallos de red y recursos en ARM64.
- Reinicio del servidor/coordinador o interrupción del trabajo: descartar las solicitudes pendientes y activas interrumpidas; no recuperar ni ejecutar automáticamente texto o voz, aunque Redis retenga registros. Invalidar generación, impedir respuestas tardías, reconciliar plazas tras verificar que trabajos anteriores cesaron y eliminar audio/temporales de manera segura. Informar al usuario autorizado que debe emitir nuevo comando; no reintentar automáticamente al reconectar. Las mutaciones ya comprometidas y auditoría conservan sus reglas de persistencia; no duplicar ni deshacer operaciones por reiniciar la cola. v1.40: retener metadatos técnicos terminales 15 min desde transición terminal, sin extensión por lectura; esquema exacto pendiente.

## Actualización v1.40 — decisiones vigentes
- Coordinador propio Redis: evaluar scripts Lua para admisión, cuotas, adquisición/promoción, expiración, cancelación, transición y liberación de plaza; no adoptar mecanismos definitivos hasta auditar y probar atomicidad, errores parciales, recuperación, aislamiento y consumo. Scripts breves, acotados, sin I/O externo ni datos reales en pruebas, con entradas validadas, permisos mínimos y operación idempotente según contrato. La atomicidad de ejecución de Lua no implica rollback automático ante errores ni resuelve por sí sola fencing, pérdida de Redis o cese efectivo de un worker. Preservar 20 pendientes globales, 5 por cuenta, 1 activa global, 60 s de cola y 60 s de ejecución incluso ante carreras; algoritmo de equidad sigue por benchmarking.
- Máximo un reintento automático por trabajo NLU/STT exclusivamente para error transitorio seguro, dentro de los 60 s originales desde inicio activo; el reintento no renueva temporizador ni crea nueva solicitud ni ocupa otra plaza. Antes de reintentar, verificar causa permitida, autorización vigente, ausencia de efectos previos inciertos y cese efectivo de intento anterior; no reintentar errores definitivos, cancelación, expiración, revocación, resultado ambiguo con efectos posibles ni trabajos interrumpidos por reinicio. No repetir mutaciones confirmadas ni volver a grabar o recuperar audio eliminado. Lista de errores, criterio de tiempo restante y mecanismo de interrupción pendientes de evidencia. Al agotar plazo o reintento, devolver estado seguro y pedir nuevo comando explícito; descartar resultados tardíos.
- Ante fallo Redis: evaluar degradación controlada por operación de la agenda, distinguiendo caché, autenticación, rate limit, idempotencia, revocación, cola y notificaciones. NLU/STT no admite ni despacha si no puede probar las invariantes y el cese del worker; no usar bypass en RAM ni recrear cuotas a ciegas. Para operaciones manuales, una consulta PostgreSQL solo es candidata si conserva autorización actual, aislamiento, revocación, límites de seguridad y capacidad; si no puede comprobarse un control, rechazar de forma segura. No confiar en cache/ETag ni en datos antiguos para autorizar. Matriz de degradación, recuperación, SLO y pruebas de fallos pendientes; no declarar continuidad garantizada.
- Máximo por grabación: 10 MB y 60 segundos de duración, ambos límites independientes y obligatorios. Validar bytes reales recibidos de forma incremental en backend incluso sin Content-Length o con longitud falsa; rechazar antes de exceder memoria/disco, validar duración real decodificada y formato permitido, sin confiar en cliente/MIME. Definir unidad exacta MB en bytes y límites de transporte/decodificación antes de implementar; medir picos concurrentes de hasta 20 pendientes y 1 activa en t4g.small candidata, limitar recursos y no aceptar cargas si no pueden manejarse de forma segura. v1.41: formatos candidatos WebM/Opus, WAV y M4A/AAC sujetos a compatibilidad; streaming con buffers acotados exclusivamente en RAM. Normalización mediante benchmarking; límites expandidos, tamaños de buffers y protocolo de transferencia pendientes. Eliminar audio tras transcribir y limpiar ante rechazo, error, cancelación, timeout o reinicio; no guardar en historial, logs, respaldos, Redis persistente ni dataset. Un reintento seguro no autoriza conservar audio más allá de transcripción exitosa.

## Actualización v1.41 — decisiones vigentes
- Formatos de entrada candidatos aprobados para evaluación: WebM/Opus, WAV y M4A/AAC. No declarar compatibilidad universal ni habilitar todos sin pruebas en navegador estable, Android/iOS reales, decodificador y Vosk sobre ARM64. Validar contenedor y códec reales, no extensión/MIME; rechazar formatos inválidos, incompatibles o no aprobados sin interpretar parcialmente. Parámetros exactos, dependencias/decodificador, licencias, límites expandidos y unidad MB en bytes pendientes. Máximo 10 MB y 60 s de duración real por grabación, incluido comando de confirmación.
- Normalización: determinar mediante benchmarking de calidad y consumo, no fijar 16 kHz/mono/PCM u otros valores como definitivos. Comparar perfiles compatibles con motor candidato, calidad de transcripción (WER/CER y errores de entidades, negaciones y fechas), CPU, RAM, latencia, tamaños y degradación bajo ruido/acentos. Evaluar Vosk en español en EC2 Ubuntu ARM64 (modelo/versión/licencia por auditar); selección definitiva condicionada a calidad, seguridad, memoria, presupuesto y plazo activo de 60 s. No incorporar otro motor ni entrenar STT sin autorización. Vosk preentrenado para STT no contradice NLU entrenado desde cero con PyTorch.
- Almacenamiento temporal: streaming con buffers acotados en RAM, sin spool a disco, persistencia Redis, S3, logs, respaldos, dataset ni grabación en historial. Evitar archivos temporales creados por proxies/decodificadores, swap y volcados con audio. Contabilizar bytes acumulados y duración decodificada; limitar expansión, recursos y aplicar backpressure. Ante saturación, rechazar/abortar de forma segura, no ampliar memoria sin límites ni pasar automáticamente a disco. Liberar buffers inmediatamente después de transcribir y ante error, cancelación, vencimiento o cierre; reinicio descarta trabajos y audio. No garantizar borrado físico instantáneo de RAM.
- La cola Redis conserva solo metadatos necesarios, no audio. Diseñar y probar admisión/transferencia streaming sin acumular hasta 20 grabaciones completas en RAM, sin decodificar simultáneamente fuera del cupo activo, y sin guardar audio para un reintento posterior a transcripción exitosa. Protocolo de admisión, backpressure, límites por buffer y total, tiempo de subida y coordinación con plazos de cola/ejecución pendientes; no declarar streaming viable hasta pruebas en t4g.small. Si no es posible, detener y presentar alternativas para aprobación. Un reintento seguro solo si datos efímeros siguen legítimamente disponibles, intento anterior terminó y cabe en plazo original; no recaptura automática.

## Actualización v1.42 — decisiones vigentes
- Comparar BiGRU, BiLSTM y Transformer compacto multitarea entrenados desde cero en PyTorch. Ninguna arquitectura neuronal queda seleccionada. Usar pesos y embeddings inicializados desde cero, incluyendo Transformer/tokenizador; no transfer learning, LLM ni embeddings preentrenados. Mantener NLU en español, exclusivamente EC2; inglés posterior. Baseline confirmado: TF-IDF + regresión logística para clasificar intenciones, CRF para secuencia BIO/entidades con características observables; vocabulario, IDF y características aprendidas únicamente sobre train. Versiones, librerías, features, hiperparámetros y tamaño de cada modelo pendientes de auditoría/experimentación.
- Comparación reproducible: mismo corpus aprobado, mismos grupos/splits congelados, catálogo, preprocesamiento compatible, protocolo y presupuesto experimental documentados; comparar precisión, tiempos, tamaño, CPU/RAM, latencia y comportamiento junto a API/PostgreSQL/Redis/STT en ARM64 candidata t4g.small. No otorgar ventaja ajustando sobre test; registrar semillas, hashes, configuraciones, hardware y resultados por clase. Selección por evidencia y aprobación, no por popularidad. ONNX sigue siendo evaluación, no runtime definitivo; medir paridad con PyTorch. No instalar, generar corpus definitivo, entrenar ni desplegar por aprobar este diseño.
- Comparar detección de comandos desconocidos mediante (A) clase OUT_OF_SCOPE/desconocida con rechazo por confianza calibrada y (B) métodos estadísticos de detección fuera de distribución (OOD), candidatos como distancia en representación o puntuación de incertidumbre; no elegir todavía método, calibrador ni umbral. Evaluar comandos fuera de alcance, próximos a clases válidas, negaciones, ambigüedades, ruido STT y errores de alta severidad. Medir falsos aceptados, falsos rechazos, precisión/recall OOD y cobertura frente a error; calibrar solo en validación y probar holdout independiente. Ante desconocido, baja confianza o ambigüedad, aclarar/rechazar sin mutación, sin inferir permiso ni ejecutar parte del comando. Backend y confirmación explícita por cada mutación permanecen obligatorios; aprobación requiere propietario y OTP APPROVAL.
- Comparar métricas por intención, entidad, operación y riesgo antes de fijar umbrales cuantitativos NLU: candidatos accuracy/macro-F1 y métricas por clase, F1 de spans exactos y errores de offsets/roles, exactitud semántica de fecha/hora y comando, segmentación, negación, error crítico, acciones incorrectas, tasa de rechazo/aceptación desconocida, calibración, latencia p50/p95/p99, RAM/CPU y tamaño. Desglosar texto limpio, transcripciones y OOD; reportar soporte por clase, variación por semilla y limitaciones. Umbrales históricos son referencias no aprobadas; no convertirlos en gates numéricos definitivos. Los gates de seguridad existentes (ninguna acción no autorizada o mutación sin confirmación en suite crítica, cero fuga y cobertura JS/TS 80% en cada métrica) no se relajan; no confundir cobertura de código con calidad del NLU. Fallo crítico bloquea publicación independientemente de promedios. Calibración y selección solo en validación; evaluación final congelada para decisión humana, nunca ajustar para pasar test.

## Actualización v1.43 — decisiones vigentes
- Almacenar modelos aprobados en S3 privado versionado, con manifiestos y hashes verificables, sujeto al presupuesto total AWS de 18 USD/mes. Separar almacén de modelos de frontend/backups/estado Terraform, bloquear acceso público, sin CloudFront público, cifrar en tránsito y reposo; IAM por rol, mínimo privilegio, runtime solo lectura de versión aprobada; publicación y cambio de versión exclusivamente manual autorizado, nunca por CI. No incluir datos reales, conversaciones, audio, secretos ni corpus crudo en artefactos publicados. Identidad inmutable por versión de objeto y SHA-256 del modelo, tokenizer, etiquetas, configuración y manifiesto; vincular versión revisada de código/dataset, cinco semillas, métricas, hardware, dependencias, precisión/runtime, formato y evidencia de aprobación. El hash requiere manifiesto de origen confiable; no cargar artefactos no confiables ni formatos de deserialización inseguros. Verificar antes de activar y fallar cerrado ante discrepancia; proteger versión activa y última versión aprobada necesaria para rollback, sin confundir retención de modelos con las tres imágenes Docker estables o los 30 días de backups. Nombres, cifrado específico, implementación de retención confirmada v1.44, procedimiento de firma/verificación de manifiestos y cuotas de almacenamiento pendientes. Si supera presupuesto, detener y presentar alternativas; no aprovisionar.
- Reentrenamiento exclusivamente manual, con dataset aprobado y evaluación completa antes de publicar; sin aprendizaje online, disparadores automáticos, incorporación automática de conversaciones ni promoción automática. Registro de solicitud, justificación, diferencias del dataset, aprobación, protocolo completo con cinco semillas, comparaciones, evaluación crítica, paridad/benchmark ARM64 y model card; preservar holdout y evidencia, gestionar datos nuevos sin contaminación. Cualquier fallo crítico bloquea promoción; requiere autorización humana independiente para publicar y desplegar. Versión actual permanece intacta durante experimento; rollback manual a artefacto aprobado, verificado y compatible. No reentrenar en EC2 productiva; entorno sigue pendiente.

## Actualización v1.44 — decisiones vigentes
- Retención de modelos S3: mantener las últimas tres versiones aprobadas completas (orden de aprobación trazable) y proteger siempre el modelo activo y todos los artefactos necesarios para rollback autorizado, aunque estén fuera de esas tres versiones. La unidad es el release completo: pesos, tokenizer, etiquetas, configuración, manifiesto, métricas, evidencia y hashes, con referencias a versiones de objetos y dependencias; nunca eliminar componentes compartidos que sigan referenciados. Versionado de S3 no equivale por sí solo a esta política; considerar versiones no actuales, marcadores de borrado y costos. Propuesta de limpieza manual: inventario, cálculo del conjunto protegido, verificación de referencias y restaurabilidad, revisión y autorización humana, eliminación acotada y auditoría. Runtime de solo lectura, CI sin permiso de publicación/borrado, sin lifecycle indiscriminado. Retención de candidatos no aprobados, número de rollbacks protegidos, implementación concreta de limpieza y costos todavía pendientes. Presupuesto total 18 USD/mes, tres últimas imágenes Docker y retención de respaldos independientes.
- Evaluar sustitución de modelo sin interrupción del NLU, condicionada a RAM disponible y pruebas en ARM64 t4g.small candidata (2 GB compartidos con los demás servicios). Comparar la memoria pico de coexistencia de ambas versiones, carga, calentamiento, swap/OOM, latencia de agenda manual, PostgreSQL, Redis y STT, sin asumir que la sustitución es viable. Propuesta técnica: descargar/verificar artefacto aprobado en zona aislada, comprobar compatibilidad y capacidad, preparar candidato sin atender solicitudes, conmutar referencia atómicamente entre operaciones y verificar salud/paridad; nunca ejecutar dos inferencias simultáneas (una activa global NLU/STT), descartar resultados obsoletos, no mezclar pesos/tokenizer/etiquetas/config de releases, preservar validez y revalidación de propuestas/confirmaciones. El mecanismo de conmutación, tratamiento de propuestas pendientes, ventana de observación, implementación y medición de la reserva mínima del 20% de RAM disponible (v1.45), estrategia de drenaje y fallback con mantenimiento del NLU requieren evaluación y autorización. Si no hay memoria o garantías suficientes, no activar ni sacrificar la agenda manual; comparar alternativas, incluida una posible ventana de mantenimiento y conservar modelo actual, y solicitar autorización antes de seleccionar (v1.46). Conservar versión activa y rollback verificados; publicación y activación siempre manuales, autorizadas e independientes de CI; rollback manual probado. No afirmar disponibilidad continua ni provisionar más recursos sin aprobación.
- Evaluación de calidad de AgendaNLU cada 15 días mediante un corpus de evaluación autorizado e independiente; no usar conversaciones privadas, audios reales ni datos de producción como fuente automática. Identificar versión activa, corpus/hash, configuración, entorno, resultados por intención/entidad/operación/riesgo, errores críticos y comparación histórica. Proteger test de selección iterativa: mantener corpus operativo versionado y separado del holdout final; no ajustar hiperparámetros sobre él sin protocolo autorizado. Evaluar en entorno aislado sin mutar agendas reales ni saturar EC2 productiva; ejecución, calendario exacto, responsables, presupuesto y umbrales de calidad pendientes. Ante fallo crítico, bloquear nuevas promociones y proponer respuesta/rollback según runbook autorizado, nunca activar o reentrenar automáticamente. Reentrenamiento exclusivamente manual con dataset aprobado y evaluación completa. No crear programaciones reales ni declarar evaluación realizada por documentar la cadencia.

## Actualización v1.45 — decisiones vigentes
- Durante sustitución de modelos reservar como mínimo 20% de RAM disponible respecto de la capacidad efectiva de memoria del servidor, incluyendo coexistencia, carga, calentamiento, conmutación y verificación; medir disponibilidad del sistema completa y límites de contenedores, no solo tamaño nominal del modelo, y no contabilizar swap como RAM libre. La métrica concreta, denominador efectivo/instrumentación, muestreo, margen sobre picos y protocolo de prueba se deben definir y validar antes de autorizar. Si el margen cae por debajo del mínimo, no iniciar/continuar activación sin interrupción; contener de forma segura al candidato y preservar modelo activo y agenda manual; no liberar recursos del activo precipitadamente ni permitir una segunda operación NLU/STT simultánea. Si no hay margen demostrable, bloquear sustitución y proponer alternativa autorizada; no aprobar mantenimiento ni ampliar EC2 automáticamente. 20% es umbral mínimo, no evidencia de suficiencia; comprobar ausencia de OOM, latencia, estabilidad y rollback con todos los servicios. Mantener aprobación humana y publicación/despliegue manual, presupuesto total AWS de 18 USD mensuales y t4g.small candidata. No afirmar sustitución exitosa ni seleccionar mecanismo sin pruebas.

## Actualización v1.46 — decisiones vigentes
- Si la sustitución sin interrupción no resulta viable (RAM, latencia, seguridad, coste, compatibilidad o cualquier gate), comparar alternativas explícitas y solicitar autorización antes de seleccionar. Candidatos no aprobados: conservar el modelo vigente y diferir activación; ventana de mantenimiento autorizada exclusiva del asistente inteligente con drenaje/cancelación segura y verificación de rollback; otras alternativas compatibles con infraestructura y presupuesto, únicamente como propuesta. Comparar indisponibilidad, RAM pico con todos los servicios, coste AWS total <=18 USD/mes, seguridad, riesgo de OOM, tiempo y confiabilidad de recuperación, versiones protegidas y experiencia del usuario. Mantener agenda manual y una operación activa global NLU/STT; conservar modelo activo y rollback, últimas tres aprobadas en S3 privado. La reserva mínima de 20% RAM disponible durante sustitución continúa obligatoria y no se puede eludir bajo una alternativa. No crear infraestructura, ampliar EC2, realizar mantenimiento, cambiar versión o degradar seguridad por inferencia. Preservar vigencias y permisos, no reejecutar comandos interrumpidos por reinicio, invalidar resultados tardíos, verificar hashes y ejecutar gates antes de solicitar aprobación. Si no existe alternativa segura aprobada, mantener modelo actual y comunicar bloqueo. Selección, protocolo exacto y ventana siguen pendientes. Reentrenamiento exclusivamente manual y evaluación quincenal con corpus autorizado.

## Actualización v1.52 — infraestructura y operación
v1.52 — decisiones OP01–OP09 vigentes; referencia canónica: `docs/operacion/CONSOLIDACION-INFRAESTRUCTURA-Y-OPERACION.md`. Las referencias históricas incompatibles se interpretan según esta versión. No se han ejecutado pruebas ni contratado recursos.
- **OP01 — Presupuesto:** Máximo 18 USD de facturación AWS por mes, incluyendo impuestos y pruebas temporales; costos externos sujetos a aprobación independiente. Contabilizar todos los recursos AWS del proyecto, uso recurrente y transitorio, cargos variables, impuestos y recursos residuales; separar terceros sin presumir gratuidad. Estimar con tarifas vigentes al evaluar, sin depender de créditos promocionales. Alertas 80/90/100% son avisos, no límite técnico garantizado. Si se prevé exceder o faltan entradas, bloquear contratación, ampliación y pruebas facturables; no apagar servicios ni degradar seguridad automáticamente. Alcance de cuenta/costos compartidos, impuestos reales, previsiones y respuesta detallada pendientes.
- **OP02 — Instancia única:** Aceptar una EC2 para MVP condicionado a pruebas satisfactorias de seguridad y recuperación. No afirmar alta disponibilidad, SLA ni suficiencia de t4g.small. Validar fallo total, recuperación independiente, restauración segura, capacidad ARM y costo antes de producción. Si falla un gate, conservar bloqueo y presentar alternativas sin ampliar recursos ni presupuesto por inferencia.
- **OP03 — Crecimiento:** Hasta 10 usuarios iniciales sigue siendo escenario de dimensionamiento, no límite de sesiones concurrentes. Antes de superar 10 usuarios exigir nueva evaluación de capacidad y costo y aprobación de su evidencia. Impedir incorporación que supere el escenario aprobado hasta validar; definir cómputo de cuentas activas, invitaciones concurrentes, mecanismo de admisión y perfil de carga antes de habilitar altas afectadas. No alterar accesos existentes automáticamente ni mezclar cuotas NLU con usuarios.
- **OP04 — RTO:** Objetivo máximo 8 horas para restablecer la agenda manual segura tras incidente grave; medir desde inicio del incidente o primera evidencia fiable de indisponibilidad hasta restauración operativa autorizada con datos, permisos, revocaciones y borrados reconciliados. Incluir detección, escalamiento, aprovisionamiento autorizado, restauración y comprobaciones. No equivale a RPO, SLA ni máximo de indisponibilidad garantizado; objetivo de restablecimiento ML y definición detallada de SLO permanecen pendientes. Si no se demuestra RTO, no aprobar gate productivo.
- **OP05 — Pérdida de protección RPO:** RPO objetivo máximo 1 hora. Cuando no pueda demostrarse protección recuperable externa reciente, bloquear nuevas escrituras de negocio y mantener solo consultas autorizadas cuando sean seguras hasta recuperar protección. Evaluar punto duradero consistente y cadena de backup/WAL verificable, no antigüedad de último objeto. No encolar ni confirmar mutaciones, aprobaciones, sincronizaciones o reintentos como si se hubieran aplicado; no retornar 304 ni lecturas si seguridad no puede comprobarse. Mantener contención, revocación y bloqueo de acceso como controles de seguridad, sin reabrir escrituras ordinarias; diseño de evidencia durable de seguridad y operaciones indispensables para reparar protección pendiente. Restablecer escrituras únicamente tras comprobar protección, integridad y autorización operativa; alertar y auditar sin secretos. Umbrales preventivos, señal, reloj, gates transaccionales y excepciones técnicas requieren diseño y pruebas.
- **OP08 — Responsabilidad:** Un administrador técnico autorizado y responsable suplente designado antes de producción. Identidades, canales, escalamiento, horarios de disponibilidad, permisos y pruebas de handover pendientes. Cuentas individuales, mínimo privilegio, sin acceso ordinario a agendas/expedientes/conversaciones ni credenciales compartidas. Si falta suplente o procedimiento verificable, no habilitar producción.

## T-029 — evaluación de presupuesto para 744 horas

Escenario de diseño en `us-east-1` al 2026-12-15. Se calcula un mes
de 31 días, Linux bajo demanda, una `t4g.small` candidata, 20 GiB gp3 al
rendimiento base y una IPv4 pública durante todas las horas. Los importes
se calculan antes de impuestos, sin créditos promocionales.

| Importe base | Operación | USD |
|---|---|---:|
| EC2 `t4g.small` | 744 × 0,0168 | 12,4992 |
| EBS gp3 | 20 × 0,08 | 1,6000 |
| IPv4 pública | 744 × 0,005 | 3,7200 |
| **Subtotal modelado** | | **17,8192** |
| **Margen frente a 18,00** | | **0,1808** |

Fuentes de tarifas de referencia. [EC2 Linux en Virginia, datos de la lista pública de AWS](https://www.cloudroutehq.com/aws/ec2-pricing),
[tarifas de EBS gp3](https://aws.amazon.com/ebs/pricing/) y
[tarifa de IPv4 pública](https://aws.amazon.com/vpc/pricing/).
Para créditos de CPU, consultar la sección T4g Unlimited de la
[tarifa bajo demanda de EC2](https://aws.amazon.com/ec2/pricing/on-demand/).

El subtotal deja fuera copias y WAL, S3 y CloudFront, estado de Terraform,
logs, transferencia, créditos de CPU, DNS, impuestos y pruebas. El gate
G12 queda pendiente. El diseño necesita entradas verificadas de demanda,
almacenamiento y facturación. Antes de elegir la topología, comparar el
escenario anterior con una alternativa que evite una IPv4 facturable y
mantenga HTTPS, alcance de usuarios, aislamiento e independencia del
respaldo. La decisión sobre red, instancia y gastos corresponde a la
autorización de aprovisionamiento.

En un escenario donde el ingreso pueda prescindir de esa IPv4, el subtotal
de EC2 y discos sería **14,0992 USD**. Quedarían **3,9008 USD** para los
demás servicios, impuestos y pruebas. Ese margen sirve para evaluar un
diseño de ingreso concreto con clientes compatibles y DNS/TLS verificables.

### T-029 · Ingreso privado y salida operativa

El 16 de diciembre de 2026 UTC se confirmaron en listas públicas de AWS
para `us-east-1` las tarifas Linux bajo demanda de `t4g.small`
(0,0168 USD/h), gp3 (0,08 USD/GB-mes), IPv4 pública (0,005 USD/h),
NAT zonal (0,045 USD/h más datos) y un endpoint de interfaz
(0,01 USD/h por zona más datos). Se verificaron los SKU
`9GWX7R3VJUG9P8Y8`, `JG3KUJMBRGHV3N8G`,
`4GQUNXTFWVSGPUZK`, `M2YSHUBETB3JX4M4` y `EN2N5TATXE673A3B`,
respectivamente. [Lista EC2 20261216174247](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/20261216174247/us-east-1/index.csv) ·
[Lista VPC 20261214171413](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/20261214171413/us-east-1/index.csv)

| Escenario para 744 h | Costos fijos incluidos, USD antes de impuestos | Resultado frente a 18 USD |
| --- | ---: | --- |
| EC2 y gp3 con una IPv4 pública permanente | 17,8192 | Margen de 0,1808 antes de los servicios restantes |
| EC2 y gp3 sin IPv4 pública | 14,0992 | Margen de 3,9008 antes de los servicios restantes |
| Base privada y NAT público zonal permanente con una IPv4 | 51,2992 | Excede el tope antes de transferencias y datos procesados |
| Base privada y un endpoint de interfaz permanente de 0,01 USD/h | 21,5392 | Excede el tope antes de datos procesados |
| Base privada y plan fijo CloudFront Business para una distribución | 214,0992 | Excede el tope mensual |

Los planes fijos Free y Pro de CloudFront carecen de VPC Origins.
Business es el primer plan fijo listado con esa función. AWS también
describe VPC Origins para CloudFront facturado por uso, sin recargo por
la función. Antes de presupuestar esa modalidad hay que contabilizar
solicitudes, transferencia, DNS y los servicios que la cuenta consuma.
Un endpoint de tipo gateway para S3 no tiene cargo propio. Siguen
aplicando almacenamiento, solicitudes, retención y transferencias de S3.
[Planes CloudFront](https://aws.amazon.com/cloudfront/pricing/) ·
[AWS sobre VPC Origins](https://docs.aws.amazon.com/pdfs/whitepapers/latest/aws-best-practices-ddos-resiliency/aws-best-practices-ddos-resiliency.pdf#page=46) ·
[Endpoint gateway de S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)

El candidato sin IPv4 pública usaría CloudFront hacia una EC2 con IPv4
privada en una subred compatible. Para evaluarlo se debe preservar la
separación de los subdominios web y API, probar HTTPS hasta el origen y
verificar que cookies, CORS, CSRF, credenciales de API, revalidación y
errores conservan su contrato con la caché de API deshabilitada. Falta
aprobar la topología y los nombres. [Requisitos de VPC Origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) ·
[Certificado HTTPS del origen](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-cloudfront-to-custom-origin.html) ·
[Reenvío de autorización](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/add-origin-custom-headers.html)

En esta máquina, `Resolve-DnsName -DnsOnly` devolvió un registro A y
ningún AAAA para `ghcr.io`. La misma consulta devolvió registros AAAA para
`pkg-containers.githubusercontent.com`, `api.resend.com` y
`logs.us-east-1.api.aws`. Es evidencia DNS local. Una salida solo IPv6
aún no acredita acceso al registro privado, instalación de parches ni
restauración desde una EC2 vacía. Antes de elegir el ingreso, se debe
validar el flujo autorizado de obtención del digest, parches e
instalación desde cero. Cualquier egress temporal facturable debe
sumarse con su duración, IPv4, bytes y retiro de recursos al total del
mes. [Tarifas de NAT e IPv4](https://aws.amazon.com/vpc/pricing/) ·
[Tarifas por interfaz](https://aws.amazon.com/privatelink/pricing/)

**AP1173 y AP1175 · evidencia parcial de escritorio.** El tope de 18 USD
incluye el impuesto aplicable, respaldos y WAL, estado y bloqueo,
observabilidad, transferencia, créditos CPU y ensayos temporales.
Quedan pendientes las cantidades de uso y los cargos compartidos de la
cuenta. G10 requiere la carga representativa de hasta diez usuarios.
G11 requiere recuperación operativa, y G12 permanece pendiente del
total inclusivo. La revisión no utilizó credenciales ni creó recursos.

#### Sensibilidad al tamaño y número de objetos WAL

El [ensayo local de almacenamiento](runbooks/recuperacion-local.md#huella-de-almacenamiento-del-ensayo)
archivó segmentos de 16 MiB tras una y tras mil transacciones ficticias.
Al estimar almacenamiento se deben contar los bytes de los objetos
retenidos y el número de operaciones, además del WAL generado por la base.
PostgreSQL conserva el tamaño del segmento cuando fuerza su cierre antes
de llenarlo. [Archivado de PostgreSQL 18](https://www.postgresql.org/docs/18/runtime-config-wal.html#GUC-ARCHIVE-TIMEOUT)

La [lista pública S3 de Virginia 20261214230727](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/20261214230727/us-east-1/index.csv)
publica 0,023 USD por GiB-mes, para el primer tramo de S3 Standard
(`WP9ANXZGBYYSGJEA`), y 0,005 USD por mil solicitudes PUT/COPY/POST/LIST
(`E9YHNFENF4XQBZR6`). La siguiente sensibilidad supone un objeto de
16 MiB sin comprimir por intervalo, un PUT por objeto y una ventana
estabilizada de 30 días. [Unidades de facturación y tarifas S3](https://aws.amazon.com/s3/pricing/#pricing-details)

| Intervalo hipotético con actividad | Objetos/30 días | GiB retenidos | Almacenamiento y PUT en USD |
| --- | ---: | ---: | ---: |
| 60 min | 720 | 11,25 | 0,26235 |
| 5 min | 8 640 | 135 | 3,14820 |
| 1 min | 43 200 | 675 | 15,74100 |

Son escenarios de costo antes de impuestos, copias base, lecturas,
reintentos, replicación y transferencia. El intervalo se usa para
comparar gastos. La política de archivado debe comprobar el punto
recuperable, la continuidad de la cadena y el retraso hasta la custodia
independiente. Una restauración depende de la base y del WAL requerido.
La compresión observada en datos ficticios deja pendiente medir objetos
reales representativos con la configuración aprobada y sus costos
completos. G11 y G12 siguen pendientes.

## T-029 · Continuidad de PostgreSQL en Virginia

**Decisión de laboratorio del 17 de diciembre de 2026.** Con gasto
incremental autorizado de 0 USD se mantienen las pruebas en Docker.
El tope mensual de 18 USD incluye impuestos y pruebas. El tope por sí
mismo no constituye una autorización de gasto.

El [modelo de Terraform](../../infra/terraform/agenda/continuity/main.tf)
compara 744 horas Linux bajo demanda en `us-east-1`. Desde `273c89d` se usan los
10 GiB de arranque y 10 GiB de datos por servidor del [diseño inicial](../vigente/05-AWS-Y-OPERACION.md).
El reparto ilustrativo 8 + 12 queda como regresión. Faltan mediciones de capacidad, espacio para
WAL, restauración y margen operativo. El servidor de aplicación candidato
es una `t4g.small`. En el escenario RDS solo conserva el disco de arranque.
Una IPv4 pública en la columna derecha añade 3,72 USD al servidor de API.
La réplica se mantiene privada.

| Alternativa | Base sin IPv4 pública (USD) | Con una IPv4 pública (USD) | Qué se recupera |
| --- | ---: | ---: | --- |
| Una EC2 con gp3 en una sola zona | 14,0992 | 17,8192 | Recrear desde copia y WAL si se pierde la zona |
| Una EC2 con dos discos de datos en espejo local | 14,8992 | 18,6192 | Un disco si el espejo está configurado y sano. Sigue dependiendo del mismo host y zona |
| Una EC2 y datos en un volumen gp3 Multi-AZ | 14,8992 | 18,6192 | Otra zona puede asumir el volumen. Se requiere cómputo, arranque y redirección de tráfico |
| Dos EC2 con PostgreSQL síncrono y dos juegos de discos | 28,1984 | 31,9184 | Otro proceso de PostgreSQL, sujeto a aislamiento del anterior y promoción segura |
| Una EC2 de aplicación y RDS PostgreSQL Multi-AZ | 41,7072 | 45,4272 | Conmutación administrada de la base. La aplicación debe reconectar y sigue dependiendo de su EC2 |

Las cifras son subtotales, sin descuentos, impuestos, egreso, CPU extra,
monitoreo, ingreso TLS, copias, solicitudes S3, pruebas, cómputo de
reemplazo o tiempo de solapamiento. Las transferencias de réplica del
propio volumen están incluidas en la [tarifa EBS Multi-AZ](https://aws.amazon.com/ebs/pricing/).
La transmisión de WAL entre dos servidores requiere evaluar la red por
separado. Con 20 GiB de arranque más 20 GiB de datos Multi-AZ se obtienen
17,2992 USD sin IPv4 pública y 21,0192 USD con ella.

La opción Multi-AZ de 10 + 10 GiB deja 3,1008 USD para el resto del mes
sin IPv4 pública. Con un segmento WAL bruto cada cinco minutos se retienen
135 GiB durante 30 días y se pagan 8 928 PUT en un mes de 31 días.
Son 3,14964 USD adicionales y 18,04884 USD antes de los demás cargos.

En el otro extremo, si cada segmento ocupara los 162 449 bytes comprimidos
del [lote sintético ARM64 emulado](runbooks/recuperacion-local.md#huella-de-almacenamiento-del-ensayo)
y cada copia diaria 3 230 847 bytes, el mismo modelo con 30 copias y
31 PUT de copia arrojaría 14,976137 USD en total, redondeando hacia arriba
al microdólar. Faltan los demás cargos y el crecimiento de la base.
La repetición de datos ficticios puede sobreestimar la compresión.
La frecuencia del ejemplo tampoco garantiza la confirmación de T-032.
No reducir protección, retención o frecuencia de custodia para ajustar
el resultado. Medir el volumen comprimido y el patrón real antes de decidir.

### Reproducción y alcance

`3055372` contiene el [catálogo de seis SKU](../../infra/terraform/agenda/continuity/catalog.json).
AWS CLI cotejó precio On-Demand, moneda, unidad y región mediante
[GetProducts](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_pricing_GetProducts.html).
Para RDS se verificó que PostgreSQL 18.7 admite `db.t4g.micro` Multi-AZ
de dos instancias con gp3 desde 20 GiB. La tarifa base del servicio de
base de datos es 744 × 0,032 + 20 × 0,23 = 28,408 USD, sin la API.
[Precios de RDS PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/).

```powershell
& ./infra/terraform/agenda/scripts/verify-public-rates.ps1
terraform -chdir=infra/terraform/agenda/continuity fmt -check
terraform -chdir=infra/terraform/agenda/continuity init -backend=false -input=false
terraform -chdir=infra/terraform/agenda/continuity validate
terraform -chdir=infra/terraform/agenda/continuity test
terraform -chdir=infra/terraform/agenda/continuity plan -input=false -lock=false
terraform -chdir=infra/terraform/agenda/continuity plan -input=false -lock=false -var=public_ipv4=true
```

Solo el primer comando consulta AWS. El resto opera sobre un directorio
aislado sin proveedores externos, recursos ni estado remoto. El uso de
`-lock=false` se limita a este cálculo local. Se verificaron ambas
versiones de Terraform, 1.9.5 y 1.17.3, con diecisiete pruebas de plan cada
una. `additional_usd` permite introducir los demás cargos por alternativa.
Los resultados distinguen costos desconocidos, exceso y necesidad de
revisión. Ninguna salida habilita despliegue. AP549, AP1173 y AP1175
siguen parciales. No se ejecutaron cambios en AWS ni en DNS.

### Diseño elegido para diez usuarios · 17 de diciembre de 2026

El titular seleccionó la EC2 privada `t4g.small`, Docker Compose, balanceador
local, gp3 Multi-AZ para datos y los trayectos siguientes. Se adopta Hostinger
para el DNS del dominio existente una vez confirmados los nombres. Continúan
pendientes los permisos, el costo completo y las pruebas de capacidad y
recuperación. La elección conserva el límite de 18 USD con impuestos y pruebas.
No autoriza aprovisionamiento, gasto adicional ni cambios DNS.

El [presupuesto elegido](../../infra/terraform/agenda/continuity/selected.tf)
de `fdb897a` separa la base fija de los escenarios de comparación. El plan
local emite `selected_budget` con 12,4992 USD de cómputo, 0,80 USD de arranque
y 1,60 USD de datos replicados. El margen de 3,1008 USD es previo a estos
costos de `selected_monthly_usd`, que requieren evidencia por partida.

| Entrada | Cargos mensuales en USD |
| --- | --- |
| `web_s3`, `cloudfront` | Objetos web y solicitudes S3, entrega y tráfico de CDN, sin duplicar transferencias |
| `backup_wal` | Copias comprimidas, WAL, custodia de decisiones y operaciones S3 |
| `egress_updates`, `monitoring` | Red, actualizaciones, registros, métricas y avisos |
| `extra_cpu_io`, `trials_recovery` | Créditos de CPU, EBS adicional, pruebas, restauraciones y solapamiento de servidores |
| `tax`, `other_aws` | Impuestos aplicables y demás cargos AWS, incluido el estado de Terraform |

Omitir importes desconocidos. El cero expresa un cargo comprobado de cero.
Mientras falten entradas, `total_usd` queda nulo. Superar el límite con un
subtotal ya produce `over_cap`. Completar los importes dentro del límite
requiere revisión. Ninguna salida permite desplegar. Los cargos externos
como Hostinger se revisan por separado. Las cinco pruebas nuevas cubren
aislamiento de escenarios, omisiones, exceso, límite y entradas inválidas.

| Trayecto | Diseño y criterio de seguridad |
| --- | --- |
| Web | CloudFront como única CDN. S3 privado con [OAC](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html), acceso público bloqueado, activos versionados con caché larga e HTML revalidado. No entregar credenciales al bucket. |
| API | HTTPS y subdominio propio. [Origen VPC de CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) con EC2 privada y proxy local. [Caché desactivada](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html), TTL de errores cero, sin sustitución por HTML. Preservar autorización, cookies, CSRF, validadores y consultas necesarios por canal. |
| Aplicación | Dos réplicas por canal que deba tolerar un fallo de proceso. Distribuir solo a réplicas listas. Mantener límites compartidos, idempotencia y una cola global con una tarea activa de voz o ML. PostgreSQL y Redis sin puertos públicos. |
| Persistencia | Arranque gp3 cifrado de 10 GiB recreable. Datos PostgreSQL en un gp3 Multi-AZ cifrado de 10 GiB, una identidad con réplica activa y otra en espera. Copia diaria y WAL comprimidos, con decisiones en custodia independiente. Retención de respaldos de 30 días y conservación de toda dependencia necesaria para restaurarlos. |

El origen VPC permite evitar IPv4 pública en la instancia y un balanceador
externo. Un ALB añadiría al menos 744 × 0,0225 = 16,74 USD más capacidad,
según el SKU `37CUWUT8GSNQEPUV` de [ELB](https://aws.amazon.com/elasticloadbalancing/pricing/).
Evaluar CloudFront por uso y revisar el consumo compartido de la cuenta.
El [plan fijo gratuito](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html)
no incluye orígenes VPC. Se requiere una puerta de enlace de Internet
asociada a la VPC, sin ruta pública necesaria en la subred privada.
Restringir el ingreso al grupo de CloudFront y validar certificado de origen.
Presupuestar por separado salida para parches, GHCR, correo, administración
y custodia. Un origen VPC solo resuelve el ingreso.

Antes de habilitar el tráfico, resolver las rutas relativas y credenciales
`same-origin` de [la web](../../apps/web/src/http.ts) con el dominio de API.
Validar CORS, CSRF y cookies o encaminar expresamente las rutas de API
del mismo origen al backend privado. Prohibir caché y caída a S3 en esas rutas.
[El servidor](../../apps/backend/src/server.ts) solo escucha en loopback y
elige un canal por proceso. Dos contenedores, uno web y uno móvil, no
aportan redundancia. Cualquier cambio de escucha y confianza en el proxy
requiere revisión de seguridad específica.

#### Fallos y actualización

- **Proceso caído.** Compose con `restart: unless-stopped` y Docker al arranque.
  El [ensayo local](runbooks/recuperacion-local.md#t-029--dos-réplicas-http-sintéticas-en-compose)
  verificó la salida del proceso. Para bloqueos persistentes se necesita
  supervisión con umbral y espera entre reintentos. Retirar del reparto
  ante pérdida de disponibilidad. Evitar reinicios en cascada si falla la base
  y evitar reenvíos automáticos de escrituras.
- **Actualización.** Probar parches de [Engine](https://docs.docker.com/engine/release-notes/29/),
  Compose e imágenes ARM64 en staging, verificar firmas y digest, retirar una
  réplica cada vez, comprobar salud y revertir si falla. Actualizar el motor
  del único host puede interrumpir el servicio. Medir memoria, créditos de CPU,
  latencia p95, escritura síncrona y carga de voz con una sola réplica sana.
- **PostgreSQL detenido.** Confirmar montaje e identidad del volumen y del
  clúster antes de reiniciar. Nunca inicializar una base en el directorio vacío.
- **Pérdida de zona.** [EBS Multi-AZ](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-multi-az-volumes.html)
  replica en la capa de almacenamiento. No exige otra EC2 activa ni conmuta
  automáticamente. Aislar al escritor, comprobar `in-sync` y `FailoverReadiness`,
  conmutar bajo autorización, levantar el host en la zona B, montar el volumen
  correcto y recuperar PostgreSQL. Reconciliar decisiones, permisos, borrados
  y avisos antes de reabrir el origen y medir RPO y RTO. Si falta protección
  verificable, bloquear escrituras ordinarias. Conservar en todo momento
  la comprobación de WAL y decisión independiente antes de confirmar éxito.
  Para corrupción o borrado lógico usar restauración a un punto seguro.

#### Compatibilidad observada el 17 de diciembre de 2026

La CLI local 2.32.21 carece de la configuración Multi-AZ en su esquema
de creación y rechaza [failover-volumes](https://docs.aws.amazon.com/cli/latest/reference/ec2/failover-volumes.html).
Se comprobaron esquemas locales sin ejecutar operaciones sobre volúmenes.
El [recurso aws_ebs_volume de hashicorp/aws v6.75.0](https://github.com/hashicorp/terraform-provider-aws/blob/v6.75.0/internal/service/ec2/ebs_volume.go)
no expone la zona de espera. Multi-Attach es distinto e incompatible.
Antes de aprovisionar hay que validar una CLI compatible y soporte declarativo
del ciclo completo, incluida la lectura del estado tras la conmutación.
El plan actual solo calcula costos. No crea infraestructura ni acepta
sustituir la réplica entre zonas por dos volúmenes independientes.
