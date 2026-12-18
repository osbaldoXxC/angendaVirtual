# Terraform, Graviton y respaldos — v1.26

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** P52, P58 y el [ADR R](../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md) permiten diseño y validación local aislada en la fase futura. Estado real, apply, credenciales, restauración productiva y gasto quedan fuera. T-029 no modifica la autoridad del backend. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/05-AWS-Y-OPERACION.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.


## Decisiones confirmadas D07/D16
| Aspecto | Valor |
|---|---|
| Región primaria | us-east-1 (Virginia) |
| Población inicial | Hasta 10 usuarios |
| Operación | 24/7, sin apagado programado |
| Procesador | ARM Graviton condicionado a compatibilidad |
| Backup PostgreSQL | Cada 24 horas |
| IaC | Terraform |
| Presupuesto AWS | Máximo 18 USD/mes (v1.25) |

Evaluar t4g.small (2 GB RAM) como candidato, no SKU definitivo; no se define SLA porcentual ni política de bloqueo de altas. El presupuesto no es cotización. Una EC2 sigue siendo punto único de fallo.

## Diseño técnico propuesto, no implementado
- Mantener EC2 Linux con API, PostgreSQL, Redis descartable, NLU propio, STT autoalojado y workers; S3 privado con CloudFront OAC para frontend; cifrado y mínimo privilegio. No agregar servicios facturados sin aprobación.
- Validar `linux/arm64` en AMI/OCI, librerías nativas, ONNX, motor STT candidato y herramientas de backup. Probar en hardware ARM real con artefactos versionados, comparar memoria, CPU, latencia, I/O, colas y créditos. Fallo de compatibilidad bloquea provisión; presentar alternativas, no cambiar a x86 automáticamente.
- Carga inicial: hasta 10 cuentas de prueba, escenarios manuales, lecturas/escrituras, refresh, recordatorios y reconexión, simultaneidad de STT/NLU limitada globalmente a 1 operación activa, con cola limitada. Medir degradación y aislamiento; conservar agenda manual ante saturación. Concurrencia NLU/STT global de 1 confirmada v1.37; capacidad de 20 pendientes y espera máxima de 60 s confirmadas v1.38; implementación y umbrales de rendimiento pendientes de evidencia.
- Estimar costo 24/7 por mes completo en us-east-1 con precios vigentes al ejecutar la tarea, sin asumir créditos. Incluir EBS, IPv4 si aplica, S3/CloudFront, backups, DNS, observabilidad y costos de estado/CI/entornos si corresponden. Incluir impuestos y pruebas AWS temporales dentro de 18 USD; registrar costos externos aparte para aprobación independiente (v1.52). Si supera 18 USD o faltan pruebas, no contratar.

## Terraform: secuencia y controles propuestos
1. Acordar versiones Terraform/provider, módulos y entornos. Backend S3 privado cifrado versionado con bloqueo confirmado v1.28; decidir bootstrap y mecanismo compatible de bloqueo. Proteger estado cifrado y acceso mínimo, no guardar secretos en Git, variables, salidas ni plan público. El estado puede contener valores sensibles aunque se marquen `sensitive`.
2. Preparar rama feature local y código declarativo tras autorización. Versionar `.terraform.lock.hcl`; excluir directorios de caché, estado, backups de estado, planes y variables sensibles. No versionar credenciales AWS. Separar entornos y permisos.
3. Ejecutar formato, validación y análisis de seguridad local en alcance autorizado. Generar plan con identidad de mínimo privilegio, revisar región, cifrado, OAC, exposición, costos, cambios destructivos y dependencias. No confundir plan con ejecución ni con evidencia de disponibilidad.
4. Exigir aprobación explícita separada para aplicar un plan revisado y vigente; no aprobar automáticamente ni permitir `destroy`, import/state surgery o publicación por inferencia. Reportar drift y replanificar si cambia el estado. Separar staging y producción; no asumir dos EC2 permanentes dentro de 18 USD.

## Backup PostgreSQL cada 24 h
- Guardar copia cifrada e íntegra fuera de la EC2 con acceso restringido. Propuesta: objetos privados separados de frontend, manifest de versiones/checksum y registro no sensible de resultados. Evaluar pgBackRest con S3 privado confirmado v1.28; selección definitiva, programación exacta, configuración del destino y reintentos por definir; retención 30 días confirmada v1.27.
- Detectar fallos, copias incompletas y ausencia de backup reciente; alertar sin datos jurídicos. Ensayar restauración aislada antes de producción; comparar esquema/versión, integridad y permisos. No restaurar contra producción sin autorización.
- Reconciliar sesiones revocadas, cambios de contraseña, códigos consumidos, vínculos retirados, citas eliminadas, autoría, acuses y outbox; no resucitar conversaciones borradas o expiradas ni archivos de voz. No reproducir operaciones ya aplicadas. La retención de backups es de 30 días (v1.27); retención de auditoría 365 días confirmada v1.30 e independiente.
- Cadencia de 24 h no garantiza RPO de 24 h: fallos de copia, retrasos o corrupción pueden ampliar pérdida; tampoco establece validación del RTO máximo 8 h (v1.52). RPO máximo 1 h y retención de backups 30 días confirmados v1.27; validación del RTO máximo 8 h (v1.52), horarios de backup, responsables y mecanismo probado de recuperación complementaria pendientes antes de producción.

## Puerta de salida
Evidencia de compatibilidad ARM, carga y costo total <= 18 USD, configuración Terraform revisada, prueba de restauración, SLO/RPO/RTO y riesgo de instancia única aprobados. Sin esas evidencias el estado es BLOQUEADO para aprovisionamiento; ninguna tarea de esta versión implica contratación o despliegue.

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
- Auditoría de seguridad y acciones: retención de 365 días, independiente de logs operativos (15 días), respaldo (30 días) e historial NLU (30 días). Minimizar datos, restringir acceso y preservar evidencia durante su ventana; no mantener payloads sensibles innecesarios. Política de excepciones legales, acceso, expiración física y esquema pendientes.
- Cita eliminada lógicamente: conservar 90 días antes de purga controlada desde la eliminación vigente; restauración funcional solo por propietario antes de purga y con autorización/versiones vigentes. La cancelación no activa por sí sola este plazo. No habilitar purga inmediata ni endpoint cliente/NLU de purga. Diseñar proceso interno idempotente, con verificación de estado y antigüedad inmediatamente antes de purgar, control de concurrencia con restauración, evidencia mínima y tratamiento seguro de relaciones. La auditoría 365 días no se borra por cascada. No reintroducir datos purgados mediante backups, caché, búsqueda o sync offline. Alcance de dependencias, referencias/tombstones, conservación legal y ejecución del procedimiento pendientes; no ejecutar jobs destructivos sin autorización. Referencia: `docs/operacion/RETENCION-Y-MONOREPO.md`.
- Monorepo confirmado: web, móvil, backend, ML, infraestructura y paquetes compartidos. Mantener fronteras entre módulos, artefactos independientes y contratos versionados; pnpm y workspaces nativos sin orquestador adicional, repositorio privado confirmados v1.31; rutas y versiones concretas pendientes.
- GitHub Container Registry (GHCR) privado con publicación manual autorizada de imágenes Docker. Usar digest inmutable verificado y credenciales de mínimo privilegio; no publicar desde GitHub Actions ni otorgar acceso de producción al CI. Conservar últimas 3 versiones estables y proteger versión activa (v1.31); identidad de lectura EC2, nombres, firma/provenance y mecanismo de limpieza pendientes. Incluir costo/transferencia y compatibilidad linux/arm64 en gate; no contratar ni publicar sin autorización.
- Alertas técnicas por correo mediante Resend; healthchecks internos cada 5 minutos. Definir umbrales, destinatarios, deduplicación, escalamiento y recuperación; no incluir datos privados ni OTP. Si EC2 o Resend falla, evaluar detector emisor independiente y evidenciar limitaciones; no presumir entrega garantizada. CloudWatch básico sujeto al presupuesto AWS 18 USD; alertas presupuestarias siguen 80/90/100, su canal específico pendiente. validación del RTO máximo 8 h (v1.52), subdominios exactos y demás decisiones no contestadas permanecen pendientes. Ver `docs/operacion/RETENCION-Y-MONOREPO.md`.

## Actualización v1.37 — decisiones vigentes
- Rendimiento API: determinar objetivos cuantitativos mediante benchmarking por tipo de operación, no fijar p95 arbitrario. Medir lecturas (incluidas 200/304), búsquedas, mutaciones, aprobaciones, refresh y sincronización, con datos sintéticos y perfiles realistas para hasta 10 usuarios iniciales; distinguir latencia extremo a extremo, tiempo servidor, p50/p95/p99, throughput, errores, CPU/RAM, I/O, DB/Redis, créditos CPU y costos. Medir NLU/STT por separado (espera en cola, procesamiento y tiempo total) y agenda manual con carga mixta, respaldos y workers. Grafana k6 confirmado para pruebas de carga; escenarios, versiones exactas tras auditoría, volumen, duración, calentamiento, criterios numéricos y procedimiento de aprobación pendientes. Comparar staging Docker local y pruebas temporales AWS solo autorizadas; no extrapolar resultados locales a t4g.small ni declarar suficiencia de 18 USD sin evidencia.
- NLU/STT autoalojados EC2: máximo una operación activa global de procesamiento entre ambos (no una por usuario, propietario, proceso o servicio), con cola acotada. Un comando de voz puede ejecutar STT y NLU secuencialmente sin ocupar dos plazas ni provocar interbloqueo; las confirmaciones humanas, espera OTP y diálogo no retienen un trabajador activo. Diseñar admisión atómica, control entre réplicas/workers, cancelación y recuperación de tarea, aislamiento por cuenta/propietario/sesión, revalidación al iniciar y antes de responder/confirmar, liberación segura ante error, revocación/expiración, rechazo explícito ante saturación sin reintentos infinitos ni mutaciones implícitas. No filtrar datos ni tamaño/actividad de otras cuentas mediante el estado de cola. Priorizar continuidad de API manual mediante aislamiento de recursos; cola nunca ilimitada. Capacidad global de 20 solicitudes pendientes (excluye la activa), espera máxima en cola de 60 s, equidad por usuario y cancelación segura confirmadas v1.38. v1.39: 5 pendientes por usuario, máximo 60 s de ejecución activa, descarte al reiniciar, coordinador propio Redis sujeto a atomicidad y polling adaptativo TanStack Query. Algoritmo equitativo por benchmarking, formato de estado/rechazo y detalles de implementación pendientes. Propuestas NLU 5 min desde su emisión, no extender por cola; audio máximo 60 s y eliminación inmediata tras transcripción (limpiar también si falla/cancela); no guardar audio en historial. No afirmar rendimiento o seguridad demostrados.

## Actualización v1.43 — decisiones vigentes
- Almacenar modelos aprobados en S3 privado versionado, con manifiestos y hashes verificables, sujeto al presupuesto total AWS de 18 USD/mes. Separar almacén de modelos de frontend/backups/estado Terraform, bloquear acceso público, sin CloudFront público, cifrar en tránsito y reposo; IAM por rol, mínimo privilegio, runtime solo lectura de versión aprobada; publicación y cambio de versión exclusivamente manual autorizado, nunca por CI. No incluir datos reales, conversaciones, audio, secretos ni corpus crudo en artefactos publicados. Identidad inmutable por versión de objeto y SHA-256 del modelo, tokenizer, etiquetas, configuración y manifiesto; vincular versión revisada de código/dataset, cinco semillas, métricas, hardware, dependencias, precisión/runtime, formato y evidencia de aprobación. El hash requiere manifiesto de origen confiable; no cargar artefactos no confiables ni formatos de deserialización inseguros. Verificar antes de activar y fallar cerrado ante discrepancia; proteger versión activa y última versión aprobada necesaria para rollback, sin confundir retención de modelos con las tres imágenes Docker estables o los 30 días de backups. Nombres, cifrado específico, implementación de retención confirmada v1.44, procedimiento de firma/verificación de manifiestos y cuotas de almacenamiento pendientes. Si supera presupuesto, detener y presentar alternativas; no aprovisionar.
- Reentrenamiento exclusivamente manual, con dataset aprobado y evaluación completa antes de publicar; sin aprendizaje online, disparadores automáticos, incorporación automática de conversaciones ni promoción automática. Registro de solicitud, justificación, diferencias del dataset, aprobación, protocolo completo con cinco semillas, comparaciones, evaluación crítica, paridad/benchmark ARM64 y model card; preservar holdout y evidencia, gestionar datos nuevos sin contaminación. Cualquier fallo crítico bloquea promoción; requiere autorización humana independiente para publicar y desplegar. Versión actual permanece intacta durante experimento; rollback manual a artefacto aprobado, verificado y compatible. No reentrenar en EC2 productiva; entorno sigue pendiente.

## Actualización v1.44 — decisiones vigentes
- Retención de modelos S3: mantener las últimas tres versiones aprobadas completas (orden de aprobación trazable) y proteger siempre el modelo activo y todos los artefactos necesarios para rollback autorizado, aunque estén fuera de esas tres versiones. La unidad es el release completo: pesos, tokenizer, etiquetas, configuración, manifiesto, métricas, evidencia y hashes, con referencias a versiones de objetos y dependencias; nunca eliminar componentes compartidos que sigan referenciados. Versionado de S3 no equivale por sí solo a esta política; considerar versiones no actuales, marcadores de borrado y costos. Propuesta de limpieza manual: inventario, cálculo del conjunto protegido, verificación de referencias y restaurabilidad, revisión y autorización humana, eliminación acotada y auditoría. Runtime de solo lectura, CI sin permiso de publicación/borrado, sin lifecycle indiscriminado. Retención de candidatos no aprobados, número de rollbacks protegidos, implementación concreta de limpieza y costos todavía pendientes. Presupuesto total 18 USD/mes, tres últimas imágenes Docker y retención de respaldos independientes.
- Evaluar sustitución de modelo sin interrupción del NLU, condicionada a RAM disponible y pruebas en ARM64 t4g.small candidata (2 GB compartidos con los demás servicios). Comparar la memoria pico de coexistencia de ambas versiones, carga, calentamiento, swap/OOM, latencia de agenda manual, PostgreSQL, Redis y STT, sin asumir que la sustitución es viable. Propuesta técnica: descargar/verificar artefacto aprobado en zona aislada, comprobar compatibilidad y capacidad, preparar candidato sin atender solicitudes, conmutar referencia atómicamente entre operaciones y verificar salud/paridad; nunca ejecutar dos inferencias simultáneas (una activa global NLU/STT), descartar resultados obsoletos, no mezclar pesos/tokenizer/etiquetas/config de releases, preservar validez y revalidación de propuestas/confirmaciones. El mecanismo de conmutación, tratamiento de propuestas pendientes, ventana de observación, implementación y medición de la reserva mínima del 20% de RAM disponible (v1.45), estrategia de drenaje y fallback con mantenimiento del NLU requieren evaluación y autorización. Si no hay memoria o garantías suficientes, no activar ni sacrificar la agenda manual; comparar alternativas, incluida una posible ventana de mantenimiento y conservar modelo actual, y solicitar autorización antes de seleccionar (v1.46). Conservar versión activa y rollback verificados; publicación y activación siempre manuales, autorizadas e independientes de CI; rollback manual probado. No afirmar disponibilidad continua ni provisionar más recursos sin aprobación.
- Evaluación de calidad de AgendaNLU cada 15 días mediante un corpus de evaluación autorizado e independiente; no usar conversaciones privadas, audios reales ni datos de producción como fuente automática. Identificar versión activa, corpus/hash, configuración, entorno, resultados por intención/entidad/operación/riesgo, errores críticos y comparación histórica. Proteger test de selección iterativa: mantener corpus operativo versionado y separado del holdout final; no ajustar hiperparámetros sobre él sin protocolo autorizado. Evaluar en entorno aislado sin mutar agendas reales ni saturar EC2 productiva; ejecución, calendario exacto, responsables, presupuesto y umbrales de calidad pendientes. Ante fallo crítico, bloquear nuevas promociones y proponer respuesta/rollback según runbook autorizado, nunca activar o reentrenar automáticamente. Reentrenamiento exclusivamente manual con dataset aprobado y evaluación completa. No crear programaciones reales ni declarar evaluación realizada por documentar la cadencia.

## Actualización v1.52 — infraestructura y operación
v1.52 — decisiones OP01–OP09 vigentes; referencia canónica: `docs/operacion/CONSOLIDACION-INFRAESTRUCTURA-Y-OPERACION.md`. Las referencias históricas incompatibles se interpretan según esta versión. No se han ejecutado pruebas ni contratado recursos.
- **OP01 — Presupuesto:** Máximo 18 USD de facturación AWS por mes, incluyendo impuestos y pruebas temporales; costos externos sujetos a aprobación independiente. Contabilizar todos los recursos AWS del proyecto, uso recurrente y transitorio, cargos variables, impuestos y recursos residuales; separar terceros sin presumir gratuidad. Estimar con tarifas vigentes al evaluar, sin depender de créditos promocionales. Alertas 80/90/100% son avisos, no límite técnico garantizado. Si se prevé exceder o faltan entradas, bloquear contratación, ampliación y pruebas facturables; no apagar servicios ni degradar seguridad automáticamente. Alcance de cuenta/costos compartidos, impuestos reales, previsiones y respuesta detallada pendientes.
- **OP02 — Instancia única:** Aceptar una EC2 para MVP condicionado a pruebas satisfactorias de seguridad y recuperación. No afirmar alta disponibilidad, SLA ni suficiencia de t4g.small. Validar fallo total, recuperación independiente, restauración segura, capacidad ARM y costo antes de producción. Si falla un gate, conservar bloqueo y presentar alternativas sin ampliar recursos ni presupuesto por inferencia.
- **OP04 — RTO:** Objetivo máximo 8 horas para restablecer la agenda manual segura tras incidente grave; medir desde inicio del incidente o primera evidencia fiable de indisponibilidad hasta restauración operativa autorizada con datos, permisos, revocaciones y borrados reconciliados. Incluir detección, escalamiento, aprovisionamiento autorizado, restauración y comprobaciones. No equivale a RPO, SLA ni máximo de indisponibilidad garantizado; objetivo de restablecimiento ML y definición detallada de SLO permanecen pendientes. Si no se demuestra RTO, no aprobar gate productivo.
- **OP05 — Pérdida de protección RPO:** RPO objetivo máximo 1 hora. Cuando no pueda demostrarse protección recuperable externa reciente, bloquear nuevas escrituras de negocio y mantener solo consultas autorizadas cuando sean seguras hasta recuperar protección. Evaluar punto duradero consistente y cadena de backup/WAL verificable, no antigüedad de último objeto. No encolar ni confirmar mutaciones, aprobaciones, sincronizaciones o reintentos como si se hubieran aplicado; no retornar 304 ni lecturas si seguridad no puede comprobarse. Mantener contención, revocación y bloqueo de acceso como controles de seguridad, sin reabrir escrituras ordinarias; diseño de evidencia durable de seguridad y operaciones indispensables para reparar protección pendiente. Restablecer escrituras únicamente tras comprobar protección, integridad y autorización operativa; alertar y auditar sin secretos. Umbrales preventivos, señal, reloj, gates transaccionales y excepciones técnicas requieren diseño y pruebas.
- **OP07 — Mantenimiento:** Ventanas manuales previamente autorizadas, notificando usuarios afectados; estimar impacto, horario/zona, alcance, estado de backups y rollback, evidencia y criterio de abortar. No implica cron fijo ni autoriza despliegue automático; CI GitHub Actions solo pruebas sin credenciales productivas. Cambios de datos, infraestructura, DNS y publicación requieren sus respectivas autorizaciones; no enviar avisos con información privada.
- **OP08 — Responsabilidad:** Un administrador técnico autorizado y responsable suplente designado antes de producción. Identidades, canales, escalamiento, horarios de disponibilidad, permisos y pruebas de handover pendientes. Cuentas individuales, mínimo privilegio, sin acceso ordinario a agendas/expedientes/conversaciones ni credenciales compartidas. Si falta suplente o procedimiento verificable, no habilitar producción.
- **OP09 — Contención:** Aprobar previamente procedimientos de contención reversibles; exigir autorización específica para restauraciones y cambios destructivos. Registrar alcance, responsable, motivo, condiciones de activación, expiración/rollback, evidencia y escalamiento. No interpretar aprobación de política como aprobación de procedimiento ejecutable ni de Terraform apply, destroy, borrado, deploy o restauración. Contención no debe omitir controles de seguridad ni ampliar acceso; procedimientos concretos y autorizadores pendientes.

## T-029 — estado Terraform, aislamiento y restauración

### Estado y plan local

Se evaluó `use_lockfile` con el
[backend S3 de Terraform](https://developer.hashicorp.com/terraform/language/backend/s3).
El diseño candidato usa un bucket privado y versionado, cifrado y TLS,
con un prefijo por entorno separado del almacén de respaldo y del frontend.
La identidad de despliegue tendrá lectura y escritura de la clave de su
estado. La eliminación se limita al archivo de bloqueo `.tflock`.
El bootstrap, los roles reales y la selección de versión siguen pendientes.
El CLI instalado en la máquina A es Terraform 1.9.5. El ensayo usa
`terraform_data` sin proveedor externo y `init -backend=false`; valida
un plan sintético de presupuesto. El bloqueo S3 y el plan del proveedor AWS
requieren una versión y configuración auditadas.

```hcl
terraform {
  required_version = ">= 1.9.5"
}

variable "budget_total_usd" {
  type = number
}

resource "terraform_data" "staging_budget" {
  input = var.budget_total_usd

  lifecycle {
    precondition {
      condition     = var.budget_total_usd >= 0 && var.budget_total_usd <= 18
      error_message = "The synthetic budget must be between 0 and 18 USD."
    }
  }
}
```

El caso local usa un directorio temporal con ese `main.tf`.

| Comando | Salida esperada y observada |
|---|---|
| `terraform fmt -check`, `terraform init -backend=false -input=false`, `terraform validate` | PASS |
| `terraform plan -input=false -lock=false -detailed-exitcode -var=budget_total_usd=18` | Código 2. Plan de un recurso sintético. |
| Mismo plan con `-var=budget_total_usd=18.01` | Código 1 por la precondición de presupuesto. |

#### Ensayo de exclusión de estado (AP568)

El 16 de diciembre de 2026 UTC se ejecutó `c7ad0cd` sobre `1e9bf20`
en Windows AMD64 con Python 3.12 y Terraform 1.17.3. Se comprobó la
firma del manifiesto con la huella publicada de HashiCorp
`C874011F0AB405110D02105534365D9472D7468F` y el SHA-256 del ZIP
`21755094fca331f6e29c07f8cb43fbf2827416ed35798eea32fcf6dade10b1b9`.
El binario se ejecutó desde un directorio temporal. Terraform 1.9.5,
la versión instalada, rechazó el argumento `use_lockfile`. La función
se introdujo en Terraform 1.10. [Archivos de Terraform 1.17.3](https://releases.hashicorp.com/terraform/1.17.3/) ·
[Clave de firma](https://www.hashicorp.com/en/trust/security#pgp-public-key) ·
[Notas de Terraform 1.10](https://github.com/hashicorp/terraform/releases/tag/v1.10.0)

El ensayo genera dos configuraciones ficticias y un servidor en
`127.0.0.1` con credenciales de prueba. El servidor espera la lectura
del estado con el primer plan ya bloqueado, y solo admite crear el
objeto `.tflock` si falta. El segundo `plan` recibe una precondición
incumplida y conserva intacto el bloqueo del primero. Una vez que
termina el primero, el reintento adquiere y libera su propio bloqueo.
Los dos planes exitosos proponen un `terraform_data` y el verificador
rechaza peticiones de escritura sobre el objeto de estado.

```powershell
python ./infra/terraform/agenda/scripts/verify-state-lock.py $terraformVerificado --legacy (Get-Command terraform).Source
```

El comando espera la ruta del ejecutable verificado en
`$terraformVerificado`. Los archivos del ensayo viven en un directorio
temporal y la configuración apunta al servidor local. Se verificó el
comportamiento del cliente con respuestas simuladas. Quedan pendientes
la prueba en un bucket autorizado con versionado y cifrado, los permisos
IAM reales y la selección de la versión operativa.
[Backend S3 y permisos de bloqueo](https://developer.hashicorp.com/terraform/language/backend/s3#state-locking)

#### Recuperación de una versión del estado (AP568 y AP569)

El 17 de diciembre de 2026 en Windows, con Python 3.12 y el mismo ZIP
verificado de Terraform 1.17.3, se probó `27d49ae`. La prueba usa un
servidor HTTP efímero en `127.0.0.1`, estado ficticio en memoria y clientes
en carpetas temporales. No requiere cuenta de AWS ni proveedores externos.

```powershell
python -B ./infra/terraform/agenda/scripts/verify-state-lock.py $terraformVerificado --legacy (Get-Command terraform).Source --recover
python -B ./infra/terraform/agenda/scripts/test-state-recovery.py -v
```

PASS local. El primer plan conservó su bloqueo frente a otro plan y a una
restauración. Tras liberarlo, el reintento del segundo plan pasó. Hubo dos
adquisiciones y dos liberaciones. El cliente no escribió estado. El modo
sin `--recover` también pasó. La versión 1.9.5 rechazó `use_lockfile`.

El simulador comprueba la versión autorizada, la versión devuelta por el
servidor, el SHA-256, la identidad del estado (`lineage`) y su número de
serie. Rechazó versiones ajenas o ausentes, hash, serie o identidad
incorrectos, un destino de otra línea de estado, un destino cambiado y
la reutilización de la aprobación después de restaurar. Con una aprobación
renovada creó una versión nueva que conserva las anteriores. El CLI real
leyó la copia restaurada mediante [terraform state pull](https://developer.hashicorp.com/terraform/cli/commands/state/pull).
El ensayo capturó la salida en memoria para comparar la serie, la identidad
y los valores sintéticos marcados sensibles sin imprimirlos.

Se reprodujo y corrigió una recuperación que ignoraba el bloqueo activo.
Se valida el destino antes de leer y de nuevo dentro de la sección crítica
que crea la versión. Dos pruebas detuvieron la respuesta HTTP durante la
lectura e introdujeron, respectivamente, un bloqueo y un cambio de versión.
En ambos casos se rechazó la restauración y se conservaron el bloqueo, el
historial y la versión que correspondían al finalizar la lectura.

AP568 y AP569 siguen parciales. La exclusión del simulador vive en un
proceso. El ejercicio no demuestra atomicidad entre objetos de S3, permisos
IAM, cifrado o aprobación humana operativa. Antes de ejecutar una
[restauración de versiones en S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/RestoringPreviousVersions.html)
se exige evidencia propia en un entorno autorizado.

### Red y condiciones de staging

La verificación local usa el Dockerfile de pruebas con usuario sin privilegios,
sistema de archivos de solo lectura, capacidades Linux descartadas, `no-new-privileges`
y red deshabilitada en ejecución. Para la base de prueba, el contenedor
publica el puerto en loopback. La restauración se prueba en un clúster
distinto que escucha por socket local. En la topología propuesta, el frontend
usa un origen S3 privado tras CloudFront OAC. El host API requiere TLS
y validación del origen web. PostgreSQL y Redis se quedan en la red privada
del servicio. La región y el montaje cifrado de datos siguen lo aprobado.
Los subdominios, el remitente, certificados y la topología de ingreso se
validarán antes de aprovisionar.

### Procedimiento para la cadena WAL

1. Crear una copia base aislada y verificar su manifiesto con `pg_verifybackup`.
2. Confirmar el segmento archivado en `pg_stat_archiver` y restaurar hacia
   un punto identificado. En cada ensayo registrar el punto durable confirmado,
   las transacciones esperadas y las excluidas.
3. Probar el caso de un segmento ausente en el directorio de prueba. Mantener
   el destino aislado si no alcanza el punto o si el registro de reconciliación
   no está disponible.
4. Con la cadena completa, comprobar el estado restaurado, reaplicar los
   eventos de revocación y baja, validar expiraciones y repetir para detectar
   escrituras duplicadas. La reconciliación precede a cualquier conexión de
   clientes. Al perder protección verificable se bloquean escrituras ordinarias
   conforme a G11.
5. Registrar la duración desde el incidente simulado y el intervalo desde el
   punto recuperado. Retirar los contenedores y datos ficticios al terminar.
   Para un ejercicio operativo se requiere almacén de WAL externo, identidad
   de pruebas y evidencia independiente de cambios posteriores al respaldo.
   Las decisiones sobre pgBackRest, lifecycle y retención de WAL siguen
   sujetas a validación con esos controles.

Los pasos usan las herramientas nativas descritas en
[recuperación continua de PostgreSQL 18](https://www.postgresql.org/docs/18/continuous-archiving.html).
La evidencia base de restauración y reconciliación está en
[A03-EVIDENCIA](A03-EVIDENCIA.md).

El [runbook I01.04](runbooks/recuperacion-local.md) define la evidencia de copias y WAL para T-032 y permite repetir la lectura desde custodia local separada.

### Ensayo de integridad de la cadena (AP539, AP540 y AP543)

Se usó el commit `c6dc180` y PostgreSQL 18.7 con la imagen de CI,
en un contenedor sin red y con dos clústeres de destino por socket local.
La copia base contiene la fila 1. La fila 2 precede al punto nombrado
y la fila 3 es posterior. Se verifica con `pg_waldump` qué segmento
contiene la marca y se comprueba que ese segmento quedó fuera de la copia
base. Una restauración usa un directorio de archivo incompleto. La otra
usa el archivo completo.

```bash
set -euo pipefail
export PGDATABASE=agenda_test PGUSER=agenda_test
test "$(uname -m)" = "$1"
root=$(mktemp -d /tmp/t029-recovery.XXXXXX)
mkdir -p /tmp/t007-wal "$root/socket" "$root/incomplete"
src() { psql -X -v ON_ERROR_STOP=1 "$@"; }
config() {
  touch "$1/recovery.signal"
  cat >> "$1/postgresql.auto.conf" <<EOF
restore_command = 'cp $2/%f %p'
recovery_target_name = 'agenda_t029_verified_point'
recovery_target_timeline = 'current'
recovery_target_action = 'promote'
EOF
}
restore() {
  pg_ctl -D "$1" -l "$2" -o "-c listen_addresses='' -k $root/socket -p 55432 -c archive_mode=off -c hot_standby=off" -t 40 -w start
}
src -c "CREATE TABLE wal_fixture (id integer PRIMARY KEY); INSERT INTO wal_fixture VALUES (1);"
pg_basebackup -D "$root/complete" -X stream --checkpoint=fast --no-password
pg_verifybackup "$root/complete"
src -Atc "SELECT pg_switch_wal();" > /dev/null
src -c "INSERT INTO wal_fixture VALUES (2);"
segment=$(src -Atc "SELECT pg_walfile_name(pg_create_restore_point('agenda_t029_verified_point'));")
echo "target_segment=$segment"
src -Atc "SELECT pg_switch_wal();" > /dev/null
for _ in $(seq 1 30); do
  if [ -s "/tmp/t007-wal/$segment" ] && [ "$(src -Atc 'SELECT last_archived_wal FROM pg_stat_archiver')" = "$segment" ]; then break; fi
  sleep 1
done
pg_waldump -p /tmp/t007-wal --rmgr=XLOG "$segment" | grep -F 'RESTORE_POINT agenda_t029_verified_point'
test ! -e "$root/complete/pg_wal/$segment"
src -c "INSERT INTO wal_fixture VALUES (3);"
cp -a "$root/complete" "$root/missing"
for archived in /tmp/t007-wal/*; do
  test "${archived##*/}" = "$segment" || cp "$archived" "$root/incomplete/"
done
config "$root/missing" "$root/incomplete"
restore "$root/missing" "$root/missing.log" || true
for _ in $(seq 1 40); do
  if grep -qF 'recovery ended before configured recovery target was reached' "$root/missing.log"; then break; fi
  if [ "$(psql -h "$root/socket" -p 55432 -X -Atc 'SELECT 1' 2>/dev/null || true)" = 1 ]; then
    cat "$root/missing.log"
    pg_ctl -D "$root/missing" -m fast -w stop
    exit 1
  fi
  sleep 1
done
grep -F 'recovery ended before configured recovery target was reached' "$root/missing.log"
if pg_isready -h "$root/socket" -p 55432 -q; then exit 1; fi
config "$root/complete" /tmp/t007-wal
restore "$root/complete" "$root/complete.log"
values=
for _ in $(seq 1 40); do
  values=$(psql -h "$root/socket" -p 55432 -X -Atc "SELECT pg_is_in_recovery(), array_agg(id ORDER BY id) FROM wal_fixture;" 2>/dev/null) && break
  sleep 1
done
test "$values" = 'f|{1,2}'
pg_ctl -D "$root/complete" -m fast -w stop
printf 'T029_ARCHIVE_COMPLETENESS_PASS arch=%s present=%s withheld=%s\n' "$(uname -m)" "$values" "$segment"
```

Para reproducir, usar el bloque Docker PowerShell de
[A03-EVIDENCIA](A03-EVIDENCIA.md) como referencia para la imagen y los
argumentos de PostgreSQL. Sustituir la publicación de puerto por
`--network none` y omitir Prisma, pues el escenario crea una sola tabla
ficticia por socket. Guardar el bloque anterior como `t029-archive.sh` en
UTF-8 con finales LF y copiarlo a `/tmp/t029-archive.sh` en el contenedor.
Ejecutar `docker exec -u postgres CONTENEDOR bash /tmp/t029-archive.sh x86_64`
con una imagen `linux/amd64`, o pasar `aarch64` con `linux/arm64`.
El contenedor es desechable y contiene exclusivamente datos ficticios.

Los ensayos AMD64 y ARM64 emulado negaron el acceso cuando faltó el segmento
`000000010000000000000004`. El servidor registró que terminó la recuperación
antes de alcanzar el objetivo. Con la cadena completa, ambos devolvieron
`pg_is_in_recovery() = false` y las filas `{1,2}`. Estos resultados
aportan evidencia local de AP539/AP540/AP543. La cadena durable,
el almacenamiento externo y el ensayo de recuperación del servicio
completo siguen en I01/I02.

El test esperó el fallo de recuperación en el registro y comprobó que no hubo
consultas exitosas antes de restaurar con la cadena íntegra. El código de
arranque de `pg_ctl` durante la emulación no sirvió como evidencia suficiente.

### Imagen de verificación ARM64

Se construyó desde la raíz con
`docker build --platform linux/arm64 --tag agenda-t029-verify:arm64-c6dc180 .`.
El resultado local tiene arquitectura `arm64` y lista OCI
`sha256:066e6a37b8baf101abd51d5884db83fa5719af5367661fc95db963ae6db2d6dc`.
Prisma generó el cliente con una advertencia de detección de OpenSSL en la
imagen de verificación. El cliente se probó contra PostgreSQL 18.7 desde
el host en los ensayos de A03 y A04. La compatibilidad del runtime completo
con bibliotecas nativas y ARM físico sigue pendiente.

Con la configuración aislada de Compose, el comando de la imagen pasó
typecheck, lint, 162 pruebas Vitest y dos pruebas Node de voz. Vitest
registró 31 pruebas omitidas. La verificación web con Edge se ejecuta
en el host.

### Alcance del plan de continuidad de T-029

El [plan local de continuidad](../../infra/terraform/agenda/continuity/main.tf)
calcula subtotales. La [prueba de réplica](runbooks/recuperacion-local.md)
funciona en Docker. Ninguno de los dos configura recursos de AWS.

Antes de diseñar una migración se debe identificar explícitamente la
instalación autorizada, el volumen que alberga PostgreSQL, el destino de
copias, el cómputo de recuperación, la zona alternativa y el modo de
aislar al primario. No inferir réplicas a partir del número de volúmenes.
Dos EBS convencionales no se sincronizan al adjuntarlos. Con
[EBS Multi-AZ](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-multi-az-volumes.html)
se solicita la zona de reserva al crear un volumen. Un volumen existente
de una sola zona requiere migración a otro volumen desde una copia
consistente. No se convierte en el lugar. Validar cifrado explícito, copia
restaurable, cadena WAL, controles de T-032, corte y reversión antes de
autorizar cualquier cambio.

El modelo local de AWS CLI 2.32.21 no expuso el campo Multi-AZ en
`aws ec2 create-volume --generate-cli-skeleton input`. La
[referencia de AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/ec2/create-volume.html)
sí documenta la opción. Antes de aprovisionar, auditar la versión de
CLI y confirmar compatibilidad del esquema del proveedor Terraform
seleccionado con el campo, sus cambios y su lectura posterior. No
sustituirlo por Multi-Attach ni crear dos discos sin replicación.
No se añadieron proveedores, estado, credenciales, identificadores de
cuenta ni dominios al repositorio.

## T-029 · Red elegida y límites de acceso

El 17 de diciembre de 2026 el titular eligió [EC2 privada y CloudFront](PRESUPUESTO-Y-GATES.md#diseño-elegido-para-diez-usuarios--17-de-diciembre-de-2026).
El diseño se validará con los siguientes criterios antes de exponer tráfico.

| Flujo | Comprobación de aceptación pendiente |
| --- | --- |
| DNS de Hostinger | Confirmar control de la zona, nombres para web y API, certificados, registros actuales y reversión. Mantener separados los registros de correo. |
| CloudFront a S3 web | Solo lectura mediante OAC sobre el origen REST del bucket. Denegar acceso público directo. Ninguna cookie ni credencial de la API debe llegar al origen estático. |
| CloudFront a API | [Origen VPC](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) hacia EC2 sin IPv4 pública. Permitir ingreso HTTPS desde el grupo de servicio de CloudFront. Probar dos usuarios y revocación para descartar reutilización de respuestas privadas, incluidos errores y 304. |
| EC2 a S3 | [Gateway Endpoint para S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html) en las tablas de rutas privadas de las zonas activa y de recuperación. Validar lectura y escritura según rol y prefijo. Denegar al escritor acceso al estado de Terraform, borrado del histórico y modificación de la retención. |
| Restauración | Verificar que el lector autorizado recupera la copia y la cadena comprimida tras el cambio de zona. Probar que un actor ajeno no obtiene los objetos. Mantener separadas las políticas de web, copias y estado. |

El endpoint de tipo Gateway no tiene cargo propio. S3 factura almacenamiento
y operaciones. No imponer a la web una condición global que exija que
CloudFront acceda a través del endpoint de los respaldos. El tráfico de
la instancia a servicios distintos de S3, incluidos GHCR, parches y correo,
requiere una solución de salida presupuestada. La selección no añade NAT,
otra distribución ni cambios en identidades. Las pruebas de red y permisos
en AWS y los cambios DNS siguen sin ejecutar.

## T-029 · Plan privado simulado y CI

**17 de diciembre de 2026.** El titular autorizó el proveedor oficial,
la CLI temporal y un flujo de comprobación automática sin credenciales AWS.
`a7bd28d` añade el [modelo de infraestructura](../../infra/terraform/agenda/private)
y `68c1484` el [flujo de GitHub](../../.github/workflows/terraform-check.yml).
Aplica a PR y a cambios en `develop` que afecten la infraestructura o el flujo.
El trabajo tiene lectura de contenido y no conserva credenciales del checkout.
No solicita OIDC, no aplica planes y no publica artefactos de despliegue.

### Verificación reproducible

Desde la raíz con Terraform 1.17.3 y, para el último comando, Bash y AWS CLI
2.43.7. El registro público de HashiCorp proporciona el proveedor durante la
inicialización. No hace falta una sesión de AWS para estos comandos.

```bash
cd infra/terraform/agenda
terraform fmt -check -recursive
terraform -chdir=continuity init -backend=false
terraform -chdir=continuity validate
terraform -chdir=continuity test
terraform -chdir=continuity plan -refresh=false -lock=false
terraform -chdir=private init -backend=false -lockfile=readonly
terraform -chdir=private validate
terraform -chdir=private test
bash scripts/verify-cli-offline.sh
```

| Alcance | Evidencia local | Pendiente |
| --- | --- | --- |
| AP520, AP1173, AP1175 | PASS de 17 pruebas y plan sin recursos en `continuity`. Seis precios públicos coinciden en Virginia. | Factura completa, impuestos, pruebas y carga real. |
| AP508 e I01.03 | PASS del plan de `private` con [proveedor simulado](https://developer.hashicorp.com/terraform/language/tests/mocking) y de dos rechazos por zonas iguales o de otra región. Comprueba EC2 privada, ingreso HTTPS, S3, OAC, TTL de errores y política de API. | Certificado de origen, DNS, restricción por host y canal, pruebas de caché y seguridad reales. |
| AP532 e I01.02 | Se comprobó el tamaño y cifrado del arranque y la plantilla del volumen de datos. La CLI temporal aceptó sin red los argumentos de creación, estado y conmutación. | No se probaron permisos de operación, creación, conexión, montaje ni conmutación reales. |

El proveedor `hashicorp/aws` 6.75.0 está fijado en el archivo de bloqueo con
hashes de Linux y Windows AMD64 obtenidos mediante `terraform providers lock`
y firma de HashiCorp. La instancia, cuenta, roles, certificados, lista de
prefijos y dominios son ficticios. La distribución se mantiene desactivada.
Los planes de infraestructura usan exclusivamente `command = plan` bajo
`terraform test`. El plan convencional corresponde solo a la calculadora.
Las comprobaciones de CI fijan por SHA-256 los paquetes de Terraform y AWS
CLI para Linux. Se validó localmente la firma de la [CLI de AWS](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)
con la clave de AWS CLI Team antes de usar el archivo temporal en Docker
sin red. La instalación de Windows 2.32.21 continúa sin cambios.

### Multi-AZ y límites de la evidencia

El [recurso de CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-ec2-volume-multiavailabilityzoneconfiguration.html)
permite declarar la réplica que falta en el recurso directo del proveedor.
La [plantilla](../../infra/terraform/agenda/private/data-volume.json)
conserva el volumen al eliminar o sustituir el recurso y exige dos zonas
distintas. Terraform modela la conexión del volumen devuelto por la pila.
Se cotejaron los nombres de los campos con el esquema regional y se confirmó
su disponibilidad mediante `cloudformation describe-type` en modo lectura.
La CLI autenticada también confirmó la oferta de t4g.small y las políticas
administradas de CloudFront. Las consultas de catálogo no garantizan capacidad.

El simulador no valida la ejecución de CloudFormation ni la deriva tras
una conmutación. Antes de operar, reconciliar zona activa, identidad del volumen
y estado de la pila. No reemplazar el disco para corregir una diferencia de
zona. Faltan identidad y permisos definitivos, egreso para actualizaciones y
correo, imágenes y arranque del servicio, custodia independiente, restauración
y retención operativa. No se añadió una caducidad automática que pudiera
eliminar WAL necesario. G10–G12 y la publicación siguen pendientes.

## T-029 · Prueba temporal en AWS y arranque de la aplicación local

El 17 de diciembre de 2026, el titular autorizó hasta 1 USD para una prueba
temporal dentro del límite mensual de 18 USD. El ensayo de infraestructura
usó el commit `0d6d252`, Terraform 1.17.3 y el proveedor AWS 6.75.0 en
`us-east-1`. El plan local partió de estado vacío, con una etiqueta exclusiva
de la prueba. Se verificó la AMI ARM64 publicada por Canonical, se cotejó
`cloudformation validate-template` y se revisaron las 16 altas del plan
guardado antes de aplicarlo. El plan se limitó a recursos temporales.

| Control | Resultado |
| --- | --- |
| `terraform apply` | PASS. 16 altas, cero cambios y cero bajas. EC2 t4g.small privada, IMDSv2, dos subredes, endpoint Gateway de S3 y dos gp3 cifrados de 10 GiB. |
| Frontend en S3 | PASS. Tres objetos coinciden con los SHA-256 de la compilación. Cifrado SSE-S3 y bloqueo de acceso público. Una consulta anónima desde la EC2 obtuvo HTTP 403 por el endpoint Gateway. |
| ARM nativo | PASS de arranque de Ubuntu ARM64, dos vCPU y lectura del volumen de datos. Queda pendiente medir concurrencia de aplicación, PostgreSQL y voz. |
| EBS en dos zonas | PASS. Cloud Control devolvió `multi-az-1` con una zona en espera. EC2 informó `in-sync` y `ready` durante la baja, después de desconectar el volumen. No se ensayó la conmutación ni la restauración de PostgreSQL. |
| Retirada | PASS. El plan de baja coincidió con las 16 direcciones del plan de alta. Terraform eliminó las 16. AWS confirmó cero volúmenes, endpoints, buckets y VPC privadas de la prueba. La EC2 quedó en estado `terminated`. |

El cálculo previo fue inferior a 0,10 USD. El cargo definitivo debe
conciliarse cuando AWS publique la factura. La prueba no usó IP pública,
NAT, balanceador administrado, registros DNS ni tráfico de usuarios.

`2a887aa` añade la prueba [staging-local](../../infra/terraform/agenda/scripts/staging-local/verify.ps1)
a GitHub Actions. Inicia un PostgreSQL desechable en loopback, aplica las 76
migraciones, compila la web y arranca el servidor real y la vista previa
por HTTPS. Las sesiones sin credencial devolvieron 401 y un origen ajeno
403, ambas respuestas con `Cache-Control: no-store`. La web y su archivo
JavaScript devolvieron 200. La integración de PostgreSQL pasó con 189
pruebas al ejecutar un archivo a la vez. En dos ejecuciones paralelas
fallaron dos pruebas de cuota de inicio de sesión en la base compartida.
La prueba de staging las ejecuta en serie. El comportamiento de la suite
paralela queda pendiente de aislar. Las pruebas de staging usan datos y
certificados sintéticos y no ejercen el proveedor de correo.

Para probar el recorrido AWS completo falta un nombre de origen y un
certificado de una CA aceptada por CloudFront para ese nombre, además del
artefacto de aplicación ARM64 y su configuración de ejecución, migración
y custodia. El titular reservó los cambios de DNS.
[Requisitos HTTPS entre CloudFront y el origen](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-cloudfront-to-custom-origin.html).
G10–G12 siguen parciales y el pipeline de GitHub valida sin credenciales AWS.

## T-029 · Nombres de staging en Hostinger

El titular autorizó usar subdominios de `oamdevsol.site` para Agenda Virtual.
Los dos certificados públicos se solicitaron en Virginia con validación
por DNS. El certificado de CloudFront cubre los nombres de web y API. El
certificado exportable corresponde al origen privado y se instalará en
el proceso que termine TLS en EC2.

| Nombre | Uso |
| --- | --- |
| `agenda-staging.oamdevsol.site` | Web de staging |
| `api-agenda-staging.oamdevsol.site` | HTTPS de la API |
| `origen-agenda-staging.oamdevsol.site` | Nombre TLS del origen VPC de CloudFront |

El 17 de diciembre de 2026 se publicaron únicamente los tres CNAME de
validación generados por ACM, con TTL de 300 segundos. Se verificó por
Hostinger que los 12 registros anteriores conservaron exactamente su
configuración. Las consultas a ambos servidores autoritativos y a dos
resolutores públicos devolvieron los tres valores previstos. Los
CNAME públicos de la web y la API se crean cuando la distribución de
staging tenga un destino comprobado. La EC2 carece de dirección pública.

Mantener los CNAME de validación para la renovación. Antes de habilitar
tráfico, instalar y verificar el certificado, su cadena y el nombre de
origen desde CloudFront. Conservar la clave privada fuera de Git y de
los archivos de estado de Terraform. Ver [validación DNS de ACM](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html)
y [HTTPS hacia el origen](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-cloudfront-to-custom-origin.html).

## T-029 · Certificados emitidos e imagen ARM64 de staging

ACM emitió los dos certificados de staging. La comprobación de los
certificados públicos verificó los nombres alternativos y la cadena.
El certificado de navegador cubre la web y la API y el exportable
cubre el origen privado. Ambos vencen el 3 de julio de 2027.

`406b2a3` añade una [receta de imagen](../../infra/terraform/agenda/runtime/Dockerfile.backend)
y un [constructor](../../infra/terraform/agenda/runtime/build.ps1). La
receta fija la base Node, pnpm y el lockfile existentes. El contexto
proviene de una lista explícita de archivos del commit, no del árbol
de trabajo. La imagen conserva Node sin privilegios y el arranque
HTTPS del backend limitado a loopback. El build Windows/Docker generó
`linux/arm64` con ID local `sha256:7bd8c478a161b83626dd8200bc068da28c77be96c473d324abed66b3e0d29994`,
1,05 GB informados por Docker y revisión `406b2a3d782efd5b04a40590b062fe544c9c6808`.

`5ca41eb` añade el [ensayo de la imagen](../../infra/terraform/agenda/runtime/verify.ps1).
En Docker Linux ARM64 emulado, con PostgreSQL 18.7 y credenciales ficticias,
pasaron las 76 migraciones, el arranque de la API como UID 1000, HTTPS
con un certificado de ensayo y los rechazos HTTP 401 y 403 con
`Cache-Control: no-store`. Se rechazó un SHA incorrecto antes de crear
contenedores. La segunda prueba cotejó el SHA esperado y retiró red,
contenedores y archivos temporales. No se publicó la imagen.

```powershell
& ./infra/terraform/agenda/runtime/build.ps1 -Platform linux/arm64
$sha = git rev-parse HEAD
$image = "agenda-t029-backend:$($sha.Substring(0,12))-arm64"
& ./infra/terraform/agenda/runtime/verify.ps1 -Image $image -Revision $sha -OpenSsl openssl
```

El ensayo requiere Docker, PostgreSQL 18.7 ya presente para ARM64 y
OpenSSL local. En Windows se puede pasar la ruta de OpenSSL de Git.
Prisma advirtió durante la generación y la migración que no detectó
OpenSSL en la imagen y seleccionó su opción de compatibilidad. Las
operaciones del ensayo completaron con éxito. La imagen de staging
incluye las dependencias necesarias para ejecutar TypeScript y migraciones.
Antes de publicación queda pendiente revisar tamaño, dependencias y parches.

Faltan probar el balanceador con las réplicas reales, entregar y montar
certificados y artefactos en EC2 por un canal autorizado, medir carga y
realizar la recuperación con PostgreSQL en AWS. Esta evidencia cubre
I01.01 y AP532 de forma parcial.

## T-029 · TLS y reparto de réplicas con Nginx en laboratorio

El titular autorizó la imagen oficial Nginx 1.30.9-alpine para la prueba
local. El [ensayo](../../infra/terraform/agenda/runtime/verify.ps1)
`a08814f` fija su digest
`sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce`.
En Docker 28.5.1 con ARM64 emulado se usó la imagen de backend de
`406b2a3d782efd5b04a40590b062fe544c9c6808` y PostgreSQL 18.7.
Las 76 migraciones y los controles de integración se ejecutaron con
datos ficticios y una red interna sin puertos publicados.

```powershell
& ./infra/terraform/agenda/runtime/verify.ps1 -Image $image -Revision $sha -WithProxy -OpenSsl openssl
```

El proxy y las dos réplicas comparten la interfaz local. Los backends
siguen escuchando exclusivamente en loopback y reciben el origen HTTPS
exterior del ensayo. Nginx comprueba certificado, nombre y cadena del
upstream. Su configuración no monta credenciales de la aplicación.
La ruta de lectura puede pasar al backend restante cuando falla una
réplica. La ruta de cierre de sesión desactiva los reintentos. Ambas rutas
devuelven `Cache-Control: no-store`.

Se verificó el aislamiento de las dos sesiones a través de ambos
upstreams, el cierre de sesión con un solo intento y que el token
revocado queda rechazado mientras la segunda cuenta sigue vigente.
Tras detener A, B respondió todas las lecturas de la fase de fallo.
El montaje y el origen del proxy se revisaron de forma independiente
y se corrigieron las observaciones sobre el origen y la prueba de
cierre de sesión durante una caída. No se habilitan TLS de producción,
fusión de canales, acceso público, publicación de imágenes ni despliegue.
Quedan pendientes el balanceador y el certificado real en AWS,
capacidad bajo carga, red de salida y G11 operativo.

## T-029 · Paquete de imágenes para entrega privada

[El empaquetador](../../infra/terraform/agenda/runtime/package.ps1) exporta
las tres imágenes ARM64 ya disponibles en el daemon local. El backend va
ligado al SHA de su compilación. PostgreSQL y Nginx quedan fijados por digest
en [image-lock.json](../../infra/terraform/agenda/runtime/image-lock.json).
El verificador coteja también el digest OCI ARM64 de ambos. El flujo usa
Docker API 1.49 o posterior y archivos OCI producidos por
`docker image save --platform linux/arm64`.
[Selección de plataforma en Docker](https://docs.docker.com/reference/cli/docker/image/inspect/).
El destino debe ser un directorio nuevo. El empaquetador exporta los TAR y
escribe el manifiesto en un directorio temporal junto al destino. Publica
el paquete con un renombrado después de completar los hashes. Un error de
exportación limpia los archivos temporales y permite reintentar con el
mismo destino. El paquete contiene tres archivos
TAR y un manifiesto con el origen de cada imagen, su nombre de importación,
tamaño y SHA-256. Los certificados, claves, variables de sesión, datos y
estado de Terraform se entregan por separado según su custodia.

```powershell
& ./infra/terraform/agenda/runtime/package.ps1 -BackendImage $image -Revision $sha -Destination $package
```

El operador comunica el SHA-256 de `manifest.json` por un canal autenticado
independiente del directorio. Con Python 3.11 o posterior, el
[verificador](../../infra/terraform/agenda/runtime/verify-package.py) valida
contenido, arquitectura, revisiones, rutas y agregados OCI. Antes de importar
comprueba las etiquetas existentes contra el digest de la variante ARM64.
Una etiqueta con un digest distinto detiene la operación. Al repetir una
importación válida reutiliza las imágenes ya coincidentes.

```bash
python3 verify-package.py "$PACKAGE_DIR" --expect-sha256 "$EXPECTED_MANIFEST_SHA256"
python3 verify-package.py "$PACKAGE_DIR" --expect-sha256 "$EXPECTED_MANIFEST_SHA256" --load
```

Usar un directorio de entrega privado y estable mientras se verifica y carga
el paquete. La huella autenticada protege el origen del manifiesto. Los
hashes calculados sobre una copia recibida no reemplazan esa comprobación.

El paquete local de prueba pesó 425 304 703 bytes, incluido el manifiesto.
Se reimportaron las tres imágenes desde los TAR y la siguiente ejecución
confirmó cero imágenes adicionales. Los binarios devolvieron ARM64,
PostgreSQL 18.7 y Nginx 1.30.9. El backend importado volvió a pasar las
76 migraciones, el cierre de sesión y la continuidad de lectura tras detener
una réplica. Se rechazaron una huella de manifiesto equivocada y un TAR
alterado de igual tamaño. La prueba emplea el backend de `406b2a3` en
Docker ARM64 emulado y no es una medición de transferencia ni rendimiento
en EC2. El paquete está preparado para el canal privado. Quedan pendientes
el traslado por el endpoint de S3, la carga en EC2, los certificados de
operación y las comprobaciones de costo y recuperación.

En PowerShell se inyectó un fallo de `docker image save` durante la
exportación de PostgreSQL, después de escribir parte del archivo. El
destino y los archivos temporales quedaron ausentes. Al repetir con Docker
en el mismo destino, el verificador aceptó las tres imágenes con el mismo
SHA-256 de manifiesto. Otro intento conservó intacto el paquete completo.

### Lectura del paquete desde la subred privada

`aa2bb46` añade al [modelo simulado de red](../../infra/terraform/agenda/private/artifacts.tf)
un bucket de artefactos cifrado, versionado y separado de la web y las
copias de PostgreSQL. El perfil de la instancia recibe solo
`s3:GetObjectVersion` para las cuatro claves bajo
`packages/<sha256-del-manifiesto>/`. Cada clave se limita a su versión
exacta y al endpoint de S3. La política del endpoint conserva las
identidades diferenciadas de escritura de respaldo y de restauración.
El perfil de artefactos carece de permiso para listar, escribir o borrar.
[Permisos S3 por versión](https://docs.aws.amazon.com/AmazonS3/latest/userguide/amazon-s3-policy-keys.html).

Después de una carga manual autorizada, registrar las cuatro versiones
devueltas por S3 junto con la huella comunicada por el canal autenticado.
Desde la EC2 privada con el perfil de lectura, ejecutar

```bash
bash fetch-package.sh "$BUCKET" "$EXPECTED_ACCOUNT" "$EXPECTED_MANIFEST_SHA256" \
  "$PACKAGE_DIR" "$MANIFEST_VERSION" "$BACKEND_VERSION" "$POSTGRES_VERSION" "$PROXY_VERSION"
```

[La descarga](../../infra/terraform/agenda/runtime/fetch-package.sh)
pide las versiones exactas al propietario indicado y usa un directorio
temporal privado junto al destino. Solo publica el directorio si el
manifiesto y los tres TAR pasan la verificación. Una descarga incompleta
o un destino que aparezca durante la operación deja la versión previa
intacta. La carga en Docker es un paso comprobable independiente.

El plan simulado pasó cuatro pruebas, incluida la denegación de una versión
S3 `null`. La forma de la petición de CLI se verificó contra loopback.
El ensayo automatizado de descarga usa una CLI ficticia para comprobar los
argumentos y la publicación local, incluida la copia alterada.
Faltan el aprovisionamiento autorizado y la comprobación de los permisos
de extremo a extremo desde la EC2 real.
