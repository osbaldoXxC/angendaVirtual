# Consolidación de infraestructura y operación — v1.52

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** OP04–06 se complementan con el [ADR R](../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md). T-029 entrega el contrato local de respaldo a T-032 sin depender de AWS. Mantener denegación de escritura hasta demostrar la protección. Las medidas locales no demuestran G11 ni G12. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/05-AWS-Y-OPERACION.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: decisiones de política aprobadas; implementación, tarifas, capacidad y ensayos pendientes. No aprovisionar, aplicar Terraform, publicar ni restaurar producción por esta versión.

## 1. Decisiones canónicas
### OP01 — Presupuesto
Máximo 18 USD de facturación AWS por mes, incluyendo impuestos y pruebas temporales; costos externos sujetos a aprobación independiente. Contabilizar todos los recursos AWS del proyecto, uso recurrente y transitorio, cargos variables, impuestos y recursos residuales; separar terceros sin presumir gratuidad. Estimar con tarifas vigentes al evaluar, sin depender de créditos promocionales. Alertas 80/90/100% son avisos, no límite técnico garantizado. Si se prevé exceder o faltan entradas, bloquear contratación, ampliación y pruebas facturables; no apagar servicios ni degradar seguridad automáticamente. Alcance de cuenta/costos compartidos, impuestos reales, previsiones y respuesta detallada pendientes.

### OP02 — Instancia única
Aceptar una EC2 para MVP condicionado a pruebas satisfactorias de seguridad y recuperación. No afirmar alta disponibilidad, SLA ni suficiencia de t4g.small. Validar fallo total, recuperación independiente, restauración segura, capacidad ARM y costo antes de producción. Si falla un gate, conservar bloqueo y presentar alternativas sin ampliar recursos ni presupuesto por inferencia.

### OP03 — Crecimiento
Hasta 10 usuarios iniciales sigue siendo escenario de dimensionamiento, no límite de sesiones concurrentes. Antes de superar 10 usuarios exigir nueva evaluación de capacidad y costo y aprobación de su evidencia. Impedir incorporación que supere el escenario aprobado hasta validar; definir cómputo de cuentas activas, invitaciones concurrentes, mecanismo de admisión y perfil de carga antes de habilitar altas afectadas. No alterar accesos existentes automáticamente ni mezclar cuotas NLU con usuarios.

### OP04 — RTO
Objetivo máximo 8 horas para restablecer la agenda manual segura tras incidente grave; medir desde inicio del incidente o primera evidencia fiable de indisponibilidad hasta restauración operativa autorizada con datos, permisos, revocaciones y borrados reconciliados. Incluir detección, escalamiento, aprovisionamiento autorizado, restauración y comprobaciones. No equivale a RPO, SLA ni máximo de indisponibilidad garantizado; objetivo de restablecimiento ML y definición detallada de SLO permanecen pendientes. Si no se demuestra RTO, no aprobar gate productivo.

### OP05 — Pérdida de protección RPO
RPO objetivo máximo 1 hora. Cuando no pueda demostrarse protección recuperable externa reciente, bloquear nuevas escrituras de negocio y mantener solo consultas autorizadas cuando sean seguras hasta recuperar protección. Evaluar punto duradero consistente y cadena de backup/WAL verificable, no antigüedad de último objeto. No encolar ni confirmar mutaciones, aprobaciones, sincronizaciones o reintentos como si se hubieran aplicado; no retornar 304 ni lecturas si seguridad no puede comprobarse. Mantener contención, revocación y bloqueo de acceso como controles de seguridad, sin reabrir escrituras ordinarias; diseño de evidencia durable de seguridad y operaciones indispensables para reparar protección pendiente. Restablecer escrituras únicamente tras comprobar protección, integridad y autorización operativa; alertar y auditar sin secretos. Umbrales preventivos, señal, reloj, gates transaccionales y excepciones técnicas requieren diseño y pruebas.

### OP06 — Avisos durante caída
Al recuperar, reconciliar outbox y recordatorios pendientes con versión efectiva, autorización, destinatarios y preferencias. Avisar únicamente sobre citas futuras autorizadas; registrar avisos vencidos sin reenviarlos. No reproducir colas ciegamente ni enviar duplicados. Conservar consentimiento push, privacidad y cancelaciones previas. Definir tratamiento de límite exacto, citas sin hora, aviso vencido de cita aún futura, incertidumbre de entrega y contrato de deduplicación antes de implementar; nunca reenviar un aviso vencido para simular cumplimiento.

### OP07 — Mantenimiento
Ventanas manuales previamente autorizadas, notificando usuarios afectados; estimar impacto, horario/zona, alcance, estado de backups y rollback, evidencia y criterio de abortar. No implica cron fijo ni autoriza despliegue automático; CI GitHub Actions solo pruebas sin credenciales productivas. Cambios de datos, infraestructura, DNS y publicación requieren sus respectivas autorizaciones; no enviar avisos con información privada.

### OP08 — Responsabilidad
Un administrador técnico autorizado y responsable suplente designado antes de producción. Identidades, canales, escalamiento, horarios de disponibilidad, permisos y pruebas de handover pendientes. Cuentas individuales, mínimo privilegio, sin acceso ordinario a agendas/expedientes/conversaciones ni credenciales compartidas. Si falta suplente o procedimiento verificable, no habilitar producción.

### OP09 — Contención
Aprobar previamente procedimientos de contención reversibles; exigir autorización específica para restauraciones y cambios destructivos. Registrar alcance, responsable, motivo, condiciones de activación, expiración/rollback, evidencia y escalamiento. No interpretar aprobación de política como aprobación de procedimiento ejecutable ni de Terraform apply, destroy, borrado, deploy o restauración. Contención no debe omitir controles de seguridad ni ampliar acceso; procedimientos concretos y autorizadores pendientes.


## 2. Topología y dependencias
- AWS us-east-1, 24/7, EC2 t4g.small candidata ARM64 Ubuntu Server 24.04 LTS, Docker Compose; API Express, PostgreSQL, Redis, NLU/STT y workers en una EC2. Entrada HTTPS mediante reverse proxy candidato; puerto público mínimo. No contratar. Dos EBS gp3 cifrados de 10 GB cada uno; preservar montaje de datos y fallo cerrado. UI S3 privado + CloudFront OAC; estado Terraform, respaldos y modelos privados separados por identidades y políticas, versionado/cifrado según decisiones vigentes.
- Dominio existente: PENDIENTE. Subdominio web: PENDIENTE. Subdominio API: PENDIENTE. Dominio remitente Resend: PENDIENTE. No inferir nombres de proyectos previos ni publicar DNS, certificados o correos hasta verificar control y aprobar configuración. Independencia web/API; TLS, CORS, cookies, CSRF, SPF/DKIM/DMARC y entregabilidad por auditar. Bloquea configuración productiva afectada, no el desarrollo local con datos sintéticos.
- NLU/STT una operación activa global, 20 pendientes globales y 5 por usuario; espera y procesamiento 60 s cada uno, reintento seguro dentro de plazo original. No alterar límites por saturación. Pruebas de RAM, CPU, latencia, créditos, disco, WAL, backup/restore, carga manual y sincronización; margen 20% de RAM para sustitución de modelo, no sustituye benchmark global. Agenda manual independiente de ML cuando seguridad/RPO lo permitan.

## 3. Matriz de operación y gates (propuesta de contrato operativo, no código)
| Situación | Lecturas | Escrituras de negocio | Evidencia/recuperación |
|---|---|---|---|
| Protección RPO comprobada y seguridad vigente | Autorizadas | Autorizadas según contrato | Verificar punto externo, versiones y permisos |
| RPO incumplido o protección indeterminada | Solo si autorizadas y seguras | Bloqueadas; sin éxito ficticio ni cola de efectos | Alerta, comprobar cadena y reparar protección |
| Seguridad indeterminada o restauración sin reconciliar | Bloqueadas donde no pueda demostrarse autorización | Bloqueadas | Contención y reconciliación antes de acceder |
| Redis caído | Evaluar por operación | Solo si se mantiene RPO y controles | Fail-closed; no fallback indiscriminado |
| Recuperación verificada | Rehabilitar tras controles | Solo tras recuperar protección y aprobación operativa | Registro de cambio, pruebas, deduplicación |
La respuesta API candidata a indisponibilidad temporal debe ser uniforme, sin datos privados ni falso 2xx/304; códigos exactos y Retry-After por definir. Revalidar al commit, incluidos workers, operaciones offline y confirmaciones NLU. No crear bypass de seguridad ni prometer revocación duradera si no puede probarse: bloquear acceso afectado. Los borradores offline siguen la política cifrada y vigencia aprobada; no se consideran escritura aplicada.

## 4. Evaluación de presupuesto (no estimación monetaria actual)
| Partida | Evidencia previa a autorización |
|---|---|
| EC2 24/7, IPv4 y créditos CPU | SKU/horas, región, tráfico, escenario pico y modo créditos |
| EBS, snapshots, WAL/backup, S3 y CloudFront | GB, IOPS, solicitudes, transferencia, versiones y retenciones |
| DNS, logs, observabilidad, secretos y Terraform | Configuración, consumo y recursos asociados |
| Pruebas temporales y limpieza | Duración, costo incremental y verificación de recursos residuales |
| Impuestos AWS | Importe aplicable, divisa y facturación real |
| Total AWS mensual | Suma de todas las partidas sin doble conteo; <= 18 USD como gate |
| Costos externos | Resend, dominio, servicios externos; aprobación independiente |
Alertas 80/90/100% (14.40/16.20/18 USD) preservadas. Verificar cómo el instrumento de alertas contabiliza impuestos y otros cargos; compensar puntos ciegos mediante revisión de factura/proyección. No afirmar que AWS Budgets detiene cargos. Si el costo no cabe, presentar alternativas y detener gasto adicional no autorizado; no recortar seguridad/retención ni apagar automáticamente.

## 5. Runbook propuesto y criterios de recuperación
1. Detectar incidente, activar alerta sanitizada y registrar inicio fiable. Si falla EC2, evaluar detector externo independiente; ausencia de correo no prueba disponibilidad.
2. Responsable o suplente activa únicamente contención reversible previamente aprobada. Bloquear escrituras por pérdida de protección; si autorización no verificable, bloquear lecturas afectadas; proteger revocación, auditoría y evidencias.
3. Verificar alcance y punto recuperable externo; medir RPO <= 1 h. Backup base diario, WAL/PITR y pgBackRest candidatos; 30 días de retención, ensayo aislado cada 15 días. Cadena íntegra, cifrado, montajes, credenciales mínimas y prevención de resurrección de datos.
4. Restauración productiva requiere autorización específica. Recuperar en entorno aislado, comprobar datos, versiones, permisos, borrados, cuentas, sesiones, auditoría y outbox. Bloquear exposición si falta evidencia durable de revocaciones posteriores.
5. Reconciliar recordatorios y registrar vencidos sin reenvío. Revalidar citas futuras, consentimiento, destinatarios, cambios y duplicados; resolver entregas inciertas sin envío ciego.
6. Restablecer agenda manual solo tras controles y medir RTO <= 8 h desde incidente hasta acceso seguro operativo. Documentar pérdida, tiempos y fallos; ML puede requerir recuperación separada, SLO pendiente. No afirmar objetivo logrado sin prueba ni alterar medición para ocultar retrasos de aprobación.
7. Recuperar protección RPO y comprobar autorización antes de abrir escrituras. Comunicar recuperación y elaborar informe sin información privada. Remediaciones y cambios de infraestructura requieren autorizaciones correspondientes.

## 6. Terraform, observabilidad y entrega manual
- Terraform estado S3 privado cifrado/versionado con bloqueo; mecanismo exacto, versiones, bootstrap, restauración y permisos pendientes. Plan revisado y aprobación separada para apply; destroy, rollback de estado y force-unlock nunca por inferencia.
- Healthchecks cada 5 min, CloudWatch básico sujeto a costo, alertas Resend; medir disponibilidad RPO/RTO, backup/WAL, disco, memoria, créditos, saturación, outbox y costo. Umbrales técnicos, detector independiente y canal alternativo por evaluar. Logs operativos 15 días, auditoría 365 días; datos minimizados. Administrador y suplente individualmente autorizados antes de producción.
- GitHub Actions solo pruebas; GHCR privado publicación manual, últimas 3 imágenes estables más activa y rollback; S3 últimas 3 versiones de modelos aprobados más activo/rollback. Sin limpieza destructiva automática. Ventana notificada, cambio autorizado, backup verificado, plan rollback, criterios abortar; no producción desde CI ni por decisión implícita.

## 7. Pendientes y estado
- P155–P160 y todo pendiente anterior no resuelto siguen abiertos; no reabrir OP01–OP09. Pendientes críticos productivos: dominios, facturación/tarifas, SKU/capacidad, protocolo de RPO, RTO demostrado, detector independiente, suplente y runbooks autorizados; seguridad/privacidad/legal v1.51 siguen vigentes.
- Desarrollo local puede avanzar por módulos autorizados; próximos bloques v1.53 plan maestro y v2.0 auditoría consolidada. No se ejecutó benchmarking, restauración, pruebas funcionales, contratación, despliegue ni revisión legal.
