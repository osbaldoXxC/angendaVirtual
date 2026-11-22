# Cambios v1.49
- v1.49: estilo profesional minimalista inspirado en Google Calendar (sin clonar marca ni interfaz); identidad índigo moderno; Tailwind CSS + shadcn/ui web, NativeWind + componentes propios móvil y React Router web, sujetos a auditoría; navegación adaptativa por resolución y dispositivo. React Navigation móvil se conserva. Cierre de decisiones de dirección UI/UX, no aprobación de implementación ni certificación visual. Referencia canónica: sistema visual y navegación, AP1059–AP1082, P139–P142.
- Añade `docs/producto/SISTEMA-VISUAL-Y-NAVEGACION.md`; P139–P142 y AP1059–AP1082. Conserva archivos, manifiestos y decisiones pendientes.
- Solo planificación: sin instalación, prototipo, auditoría técnica, implementación ni ejecución funcional.

# Cambios v1.48
- Decisiones v1.48: evaluar Piper TTS local en dispositivos compatibles; velocidad 1× predeterminada, configurable por usuario en 0.5×–2× con pasos 0.25×; títulos deterministas por intención y editables; valoraciones 30 días; comparar alternativas de acceso por privacidad/utilidad; investigar alternativas gratuitas de entrenamiento y comparar con entorno local. Evaluaciones no equivalen a selección ni autorización. Ver documento canónico y AP1035–AP1058, P135–P138.
- Añade `docs/ml/TTS-LOCAL-TITULOS-Y-RETENCION-FEEDBACK.md`; P135–P138 y AP1035–AP1058. Conserva decisiones pendientes, archivos y manifiestos.
- Solo planificación. No instalación, auditoría de proveedores, entrenamiento, transferencia, implementación ni ejecución funcional.

# Cambios v1.47
- Confirma evaluación Piper en español, velocidad normal configurable por usuario, detener/pausar/reanudar, historial por conversaciones, valoración positiva/negativa con motivo opcional sin recopilación automática y evaluación local/gratuita sin transferir datos privados.
- Añade `docs/ml/TTS-HISTORIAL-FEEDBACK-Y-ENTORNO.md`, P129–P134 y AP1011–AP1034. Conserva decisiones pendientes y manifiestos.
- Solo planificación: sin instalación, transferencias, entrenamiento, implementación, pruebas funcionales ni despliegue.

# Cambios v1.46
- Confirma benchmarking de máximo de turnos, comparación de Redis/memoria para contexto, revisión de transcripciones ante incertidumbre/ambigüedad, piloto de 500 ejemplos y comparación de alternativas de activación previa autorización. Conversaciones simultáneas y catálogo de intenciones permanecen pendientes.
- Añade `docs/ml/CONTEXTO-STT-PILOTO-Y-ACTIVACION.md`, P125–P128 y AP987–AP1010; mantiene los demás pendientes.
- Solo planificación: sin instalación, piloto, dataset, entrenamiento, implementación, pruebas funcionales ni despliegue.

# Cambios v1.45
- Confirma comparación de métricas de acuerdo mediante piloto, consenso documentado de revisores, aclaraciones específicas con alternativas autorizadas, contexto activo 30 minutos desde última interacción y margen mínimo de RAM disponible 20% durante sustitución. Catálogo de intenciones explícitamente pendiente.
- Añade `docs/ml/ACUERDO-CONTEXTO-Y-MARGEN-RAM.md`, P121–P124 y AP963–AP986. Mantiene los pendientes no resueltos.
- Solo planificación: sin instalación, piloto, dataset, entrenamiento, implementación, pruebas funcionales ni despliegue.

# Cambios v1.44
- Confirma generación reproducible y fijación previa de cinco semillas, comparación de distribución equilibrada y por frecuencia, doble revisión del 100%, retención de las tres últimas versiones aprobadas en S3 más activo y rollback, evaluación de sustitución sin interrupción condicionada a RAM y evaluación NLU cada 15 días con corpus autorizado.
- Añade `docs/ml/REVISION-EXPERIMENTOS-Y-ACTIVACION.md`, P117–P120 y AP939–AP962; conserva pendientes no contestados.
- Solo planificación: sin instalación, semillas generadas, corpus, implementación, entrenamiento, pruebas funcionales, automatizaciones ni despliegue.

# Cambios v1.43
- Confirma comparación de tokenización por palabras/caracteres/subpalabras desde cero, corpus inicial de 5000 ejemplos ampliable, cinco semillas por experimento, comparación FP32/FP16/INT8, S3 privado versionado con manifiestos/hashes sujeto a presupuesto y reentrenamiento exclusivamente manual con evaluación completa.
- Añade docs/ml/TOKENIZACION-REPRODUCIBILIDAD-Y-REGISTRO.md, P113–P116 y AP915–AP938; conserva pendientes no contestados.
- Solo planificación: sin instalación, implementación, corpus generado, entrenamiento, pruebas funcionales ni despliegue.

# Cambios v1.42
- Confirma benchmarking BiGRU/BiLSTM/Transformer compacto desde cero; baseline TF-IDF + regresión logística y CRF; comparar Label Studio y anotación propia; proporciones según tamaño/distribución; comparar detección desconocida y métricas por intención/entidad/operación/riesgo antes de umbrales.
- Añade docs/ml/COMPARACION-MODELOS-Y-EVALUACION.md, P110–P112 y AP891–AP914; conserva pendientes anteriores. Corrige proporciones y metas históricas a referencias experimentales.
- Solo planificación: sin instalación, implementación, corpus definitivo, entrenamiento, pruebas funcionales ni despliegue.

# Cambios v1.41
- Confirma formatos candidatos WebM/Opus, WAV y M4A/AAC; normalización por benchmark; evaluación Vosk español; streaming RAM acotada; longitud de texto por evaluación; comparar generación/anotación antes de construir dataset.
- Añade docs/ml/AUDIO-STREAMING-Y-ESTRATEGIA-DATASET.md, P107–P109 y AP867–AP890. Conserva pendientes anteriores.
- Solo planificación: sin instalación, implementación, pruebas funcionales, entrenamiento ni despliegue.

# Cambios v1.40
- Confirma polling 1–5 s, TTL terminal 15 min, evaluación de Lua, un reintento transitorio seguro dentro de plazo original, evaluación de degradación por operación ante Redis y audio máximo 10 MB.
- Añade docs/arquitectura/17-POLLING-RESILIENCIA-Y-AUDIO.md, P104–P106 y AP843–AP866. Conserva pendientes anteriores.
- Solo planificación: sin instalación, implementación, pruebas funcionales, entrenamiento ni despliegue.

# Cambios v1.39
- Confirma benchmarking de equidad, 5 pendientes por usuario, máximo activo 60 s, descarte tras reinicio, coordinación propia Redis con pruebas de atomicidad y polling adaptativo TanStack Query.
- Añade docs/arquitectura/16-COORDINACION-REDIS-Y-POLLING.md, P102–P103 y AP819–AP842. Conserva pendientes anteriores.
- Solo planificación: sin instalación, implementación, pruebas funcionales, entrenamiento ni despliegue.

# Cambios v1.38
- Confirma cola global de 20 pendientes más 1 activa, espera de 60 s, equidad por usuario, cancelación segura, bloqueo de vulnerabilidades críticas y altas con revisión de falsos positivos y axe-core/Playwright con pruebas manuales web/móvil.
- Añade docs/arquitectura/15-COLA-NLU-STT-Y-GATES.md, P99–P101 y AP795–AP818. Conserva pendientes anteriores.
- Solo planificación: no instalación, ejecución funcional, entrenamiento ni despliegue.

# Cambios v1.37
- Confirma benchmarking API por operación, concurrencia global STT/NLU de una operación activa con cola limitada, WCAG 2.2 AA y accesibilidad nativa móvil, ZAP/Semgrep/Gitleaks/Trivy sujetos a auditoría, Grafana k6 y perfiles 4G/Wi-Fi tolerantes a desconexiones.
- Añade docs/arquitectura/14-RENDIMIENTO-SEGURIDAD-Y-ACCESIBILIDAD.md, P95–P98 y AP771–AP794. Conserva pendientes anteriores, sin inventar SLO, capacidad de cola o configuración técnica.
- Solo planificación: no instalación, pruebas funcionales, auditoría real, entrenamiento ni despliegue.

# Cambios v1.36
- Confirma en-US, auditorías cada 15 días y ante vulnerabilidades críticas, V8 Vitest y cobertura compatible Istanbul Jest con agregación verificada, Android mínimo mediante auditoría Expo/seguridad, Chrome/Edge/Firefox/Safari estables vigentes. iOS mínimo expresamente pendiente.
- Añade docs/arquitectura/13-COMPATIBILIDAD-AUDITORIA-Y-COBERTURA.md, P91–P94 y AP747–AP770. Mantiene pendientes anteriores.
- Solo planificación: no instalación, auditoría real de dependencias, código, entrenamiento, pruebas funcionales ni infraestructura.

# Cambios v1.35
- Confirma i18next/react-i18next, es-MX predeterminado modificable, idioma independiente por dispositivo, NLU/STT/TTS español MVP e inglés posterior; cobertura 80% en líneas, funciones, ramas y sentencias por separado más críticos; versiones estables exactas auditadas y lockfile obligatorio.
- Añade docs/arquitectura/12-IDIOMAS-COBERTURA-Y-DEPENDENCIAS.md, P87–P90 y AP723–AP746. Conserva pendientes sin resolver: UI, router, entrenamiento, Python concreto, RTO, subdominios y demás.
- Solo planificación: no instalación, código, entrenamiento, pruebas funcionales ni infraestructura.

# Cambios v1.34
- Confirma React Navigation, React Hook Form con Zod, Axios compartido, cobertura global JS/TS mínima 80% con todos los críticos y español/inglés desde primera versión. Aprueba comparar React Router y TanStack Router, no selecciona ganador.
- Añade docs/arquitectura/11-NAVEGACION-HTTP-I18N-Y-COBERTURA.md, P82–P86 y AP699–AP722; conserva decisiones pendientes, incluido alcance NLU inglés, UI, entrenamiento y RTO.
- Solo planificación: no se instalaron dependencias, implementó aplicación, ejecutaron pruebas funcionales, entrenó modelo ni aprovisionó infraestructura.

# Cambios v1.33
- Confirma React/TypeScript/Vite, TanStack Query y Zustand para interfaz, ESLint/Prettier/TypeScript estricto y Maestro E2E móvil complementado por dispositivos físicos. Librerías UI web y móvil expresamente pendientes.
- Añade docs/arquitectura/10-FRONTEND-ESTADO-Y-CALIDAD.md, P77–P81 y AP675–AP698; actualiza referencias anteriores a herramienta E2E móvil pendiente. Preserva decisiones, documentos y manifiestos previos.
- Solo planificación: no se instalaron herramientas, implementó aplicación, ejecutaron pruebas funcionales, entrenó modelo ni aprovisionó infraestructura.

# Cambios v1.32
- Confirma Node.js 24 LTS, selección Python mediante auditoría, REST Markdown, Zod compartido con validación obligatoria backend y Vitest/Jest Expo/Playwright. El entorno de entrenamiento NLU continúa pendiente.
- Añade docs/operacion/RUNTIMES-CONTRATOS-Y-PRUEBAS.md, P73–P76 y AP651–AP674. Sustituye referencias vigentes a OpenAPI obligatorio y entrenamiento local decidido. Conserva archivos, decisiones anteriores y manifiestos de skills.
- Solo planificación: no se instaló software, implementó aplicación, ejecutó pruebas funcionales, entrenó modelo ni aprovisionó infraestructura.

# Cambios v1.31
- Confirma pnpm, workspaces nativos, repositorio privado, Prisma ORM, PyTorch con evaluación ONNX y retención GHCR de últimas 3 versiones estables con protección de activa.
- Añade docs/operacion/HERRAMIENTAS-Y-ARTEFACTOS.md, P69–P72 y AP627–AP650; mantiene decisiones pendientes, archivos y skills previos.
- Documentación solamente: no se instaló software, implementó aplicación, entrenó modelo, creó repositorio, publicó ni eliminó imágenes, aprovisionó infraestructura ni ejecutó pruebas funcionales.

# Cambios v1.30
- Confirma auditoría 365 días, citas eliminadas 90 días antes de purga controlada, GHCR privado con publicación manual, alertas técnicas por Resend, healthchecks cada 5 minutos y monorepo web/móvil/backend/ML/infra/compartidos.
- Añade docs/operacion/RETENCION-Y-MONOREPO.md, P65–P68 y AP603–AP626; conserva RTO y restantes decisiones pendientes, documentos y skills.
- Documentación solamente: no se ejecutó purga, implementación, pruebas funcionales, publicación de imágenes, creación de repositorio, aprovisionamiento ni despliegue.

# Cambios v1.29
- Confirma subdominios independientes web/API, GitHub Actions solo pruebas y despliegue completamente manual, Ubuntu Server 24.04 LTS ARM64, CloudWatch básico y healthchecks internos sujetos a presupuesto, logs operativos de 15 días. Nombres exactos de ambos hosts pendientes.
- Añade docs/operacion/ENTREGA-MANUAL-Y-OBSERVABILIDAD.md, P61–P64 y AP579–AP602; conserva RTO y demás pendientes, documentos y skills.
- Documentación solamente: sin implementación, cotización, pruebas funcionales, entrenamiento, aprovisionamiento, configuración real de CI/CloudWatch, DNS o despliegue.

# Cambios v1.28
- Confirma evaluar pgBackRest con S3 privado, subdominio de dominio existente, estado Terraform S3 privado cifrado versionado con bloqueo, alertas AWS 80/90/100%, ensayos aislados cada 15 días y EBS 10 GB sistema + 10 GB datos.
- Añade docs/operacion/ESTADO-DNS-Y-RESILIENCIA.md, P57–P60 y AP555–AP578; conserva RTO y demás pendientes, documentos y skills.
- Documentación solamente: sin implementación, cotización, selección definitiva de herramientas/instancia, pruebas funcionales, entrenamiento, aprovisionamiento o despliegue.

# Cambios v1.27
- Confirma EBS gp3 inicial 20 GB ampliables, retención de respaldos 30 días, RPO máximo objetivo 1 h con recuperación complementaria, evaluación t4g.small ARM 2 GB y staging Docker local con pruebas AWS temporales autorizadas. RTO explícitamente pendiente.
- Añade docs/operacion/RECUPERACION-PUNTUAL-Y-STAGING.md, P54–P56 y AP531–AP554; actualiza referencias obsoletas. Preserva los demás pendientes, skills y archivos.
- Documentación solamente: sin implementación, cotización, selección definitiva de instancia, pruebas funcionales, entrenamiento, aprovisionamiento o despliegue.

# Cambios v1.26
- Confirma us-east-1 Virginia, hasta 10 usuarios iniciales, servicio 24/7, ARM Graviton condicionado a compatibilidad, respaldos PostgreSQL cada 24 h y Terraform.
- Añade docs/operacion/TERRAFORM-Y-RESPALDOS.md, P51–P53, AP507–AP530 y exclusiones Terraform seguras; corrige referencias pendientes de región/IaC. Conserva todos los demás pendientes, skills y archivos.
- Documentación/prevención únicamente. Sin implementación, selección de SKU, cotización, entrenamiento, pruebas funcionales, aprovisionamiento ni despliegue.

# Cambios v1.25
- Confirma contraseña mínimo 12 y frases, bloqueo de comprometidas, revocación total al cambio/recuperación, controles vocales independientes, APPROVAL reenvío 60 s y 2/15 min sin reiniciar intentos, sin vencimiento adicional por inactividad online y presupuesto AWS máximo 18 USD/mes.
- Añade docs/operacion/PRESUPUESTO-Y-GATES.md, P49–P50 y AP483–AP506; preserva decisiones pendientes y demás archivos.
- Documentación únicamente; sin implementación, entrenamiento, pruebas funcionales ni despliegue.

# Cambios v1.24
- Confirma APPROVAL de 3 min con formato e intentos LOGIN, propósito independiente; sexta sesión con selección explícita de anterior; access 15 min y refresh absoluto 30 días con rotación; configuración previa a voz; ninguna exportación de conversaciones NLU.
- Actualiza decisiones, preguntas, seguridad, contratos, clientes, ML, skills y AP459–AP482. Conserva archivos y decisiones restantes.
- Documentación únicamente; sin implementación, entrenamiento, instalación ni despliegue. Pruebas funcionales no ejecutadas.

# Cambios v1.23
- Confirma borrado anticipado individual/total del historial, máximo 5 instrucciones por comando, reautenticación por código de correo para toda aprobación, privacidad vocal configurable por usuario, máximo 5 sesiones activas y lista/actividad/cierre remoto de sesiones propias.
- Añade docs/backend/SESIONES-Y-REAUTENTICACION.md, P46–P48 y AP435–AP458; actualiza contratos, seguridad, UX, offline, NLU, roadmap y skills. Conserva todos los otros pendientes.
- Documentación únicamente; sin código, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.22
- Confirma audio máximo 60 s, eliminación inmediata tras transcripción, benchmark TTS local, historial privado 30 días, instrucciones separadas con confirmación individual y aprobación NLU explícita por propietario original.
- Añade docs/ml/PRIVACIDAD-Y-COMANDOS.md, preguntas P42–P45 y AP411–AP434. Actualiza D13/D10 y documentos relacionados; conserva decisiones pendientes.
- Documentación únicamente: sin implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.21
- Confirma administración directa de modalidades por propietario/asistentes con vínculo vigente, nombres únicos por propietario sin distinguir mayúsculas, retirada bloqueada por citas activas con referencias históricas, confirmación NLU por botón o voz explícita, propuestas de 5 minutos y STT autoalojado EC2.
- Actualiza D13/D25, P10/P27/P35/P39/P40, permisos, contratos, seguridad, UX, arquitectura, skills y AP387–AP410 (diseñadas, no ejecutadas). Mantiene otras decisiones pendientes.
- Documentación únicamente; sin implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.20
- Confirma modalidad presencial por defecto modificable, catálogo personalizado por propietario, enlace de reunión/teléfono opcionales, reutilización de nombres de categoría retirada con ID nuevo, NLU exclusivamente online EC2 y confirmación de toda mutación.
- Actualiza D02/D03/D10/D13/D22/D25, P10/P27/P30/P35/P38 y añade P39–P41; AP363–AP386 diseñadas. Preserva pendientes y skills.
- Documentación únicamente; sin implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.19
- Confirma modalidad presencial/virtual/telefónica/otra personalizada, formato AM/PM, actividad pendiente/en proceso actual o futura, restauración histórica no seleccionable, nombre único por propietario sin distinguir mayúsculas y tema por dispositivo.
- Actualiza D12/D22/D25, P8/P28/P30/P35/P37/P38 y AP339–AP362. Conserva detalles pendientes y todas las skills. Documentación únicamente; sin implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.18
- Confirma normal predeterminada y modificable; urgente solo distinción visual y filtros sin alertas adicionales; dirección obligatoria solo presencial; vista inicial mensual; semana desde lunes; retirada de categorías bloqueada solo por citas activas con referencias históricas preservadas.
- Actualiza D12/D22/D25, P30 y P34–P38, contratos, skills y casos AP315–AP338. Mantiene detalles pendientes.
- Conserva todos los archivos y skills. Documentación únicamente; no implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.17
- Confirma campos requeridos y ubicación, prioridades, máximo 10 categorías opcionales, bloqueo de eliminación de categoría asociada y vistas diaria/semanal/mensual.
- Amplía D12/D19/D22 y D25; actualiza P30 y agrega P34–P38, conserva los demás pendientes. AP291–AP314 diseñadas, no ejecutadas.
- Conserva archivos y skills; documentación únicamente, sin implementación, entrenamiento, instalación ni despliegue.

# Cambios v1.16
- Confirma D21/D22/D24: categorías múltiples opcionales, gestión de catálogo por dueño o asistente previa aprobación, cruces sin fin por inicio, ocho campos de búsqueda, básica offline y disponibilidad privada solo ocupado.
- Actualiza P29–P31 sin cerrar detalles pendientes; AP267–AP290 diseñados, no ejecutados. Conserva archivos y skills; sin implementación, entrenamiento ni despliegue.

# Cambios v1.15
- Confirma D19–D24: cruce con aviso/confirmación, ajuste día nominal a último día de mes, categorías personalizadas con colores, inicio obligatorio y fin opcional, adjuntos pospuestos, búsqueda tolerante con filtros.
- Añade CATEGORIAS-BUSQUEDA-Y-DISPONIBILIDAD.md, P29–P33 y AP243–AP266. Conserva decisiones y skills previas. Documentación sin implementación, entrenamiento, pruebas funcionales ni despliegue.

# Cambios v1.14
- Confirma avisos offline 48/24/1 h, tres opciones de resolución manual, preservación de citas pasadas/realizadas al editar series, tres modos de finalización, disponibilidad de día completo configurable y eventos de varios días.
- Alinea D18–D20, P23–P26, arquitectura, API, dominio, seguridad, UX, NLU, skills y roadmap; AP219–AP242 diseñados, no ejecutados.
- Conserva archivos, skills externas y pendientes restantes. No se implementó aplicación, entrenó, instaló ni desplegó.

# Cambios v1.13
- Confirma rango y datos offline, matriz de ocho operaciones, purga incluso cola al vencer 7 días, tres ámbitos recurrentes y hora individual para recordatorios sin hora.
- Actualiza D18–D20, P23–P26, módulos y AP201–AP218. Conserva pendientes y skills. Sin implementación, entrenamiento, instalación, ejecución de pruebas funcionales ni despliegue.

# Cambios v1.12
- Confirma offline cifrado solo Android/iOS, máximo 7 días desde validación exitosa, desbloqueo por biometría o credencial segura del dispositivo, sincronización automática con resolución manual de conflictos mostrando diferencias, TTS automático solo por entrada de voz.
- Actualiza D18/D13, P23/P24/P27, módulos, skills y AP185–AP200; conserva pendientes, archivos y selección externa. Retira alternativa de persistencia privada offline web del diseño vigente.
- Documentación únicamente: sin implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.11
- Confirma tema claro/oscuro automático/manual, offline cifrado/sincronización posterior, pulsar para hablar con respuesta escrita y hablada, fecha sin hora/día completo y recurrencias diarias/semanales/mensuales/anuales/personalizadas.
- Añade D18–D20, P23–P28, tres módulos especializados y AP161–AP184. Conserva políticas anteriores y decisiones pendientes.
- Documentación únicamente: no implementación, entrenamiento, instalación, pruebas funcionales ni despliegue.

# Cambios v1.10
- Confirma formato LOGIN, rotación con renovación sin reiniciar errores, límites de recordatorios y zona visual automática con prioridad manual.
- Actualiza D09/D11, preguntas, contratos, seguridad, caché, clientes, NLU, roadmap y skills relevantes; añade AP141–AP160.
- Conserva todos los archivos y las skills; documentación únicamente, sin implementar ni desplegar.

# Cambios v1.9
- Confirma código LOGIN alfanumérico de 8 caracteres, 120 s entre reenvíos y máximo 3 en 30 min por cuenta; conserva TTL, intentos y recuperación.
- Confirma intervalos personalizados, selección inicial del propietario y responsables, y detección de zona del dispositivo con configuración manual.
- Actualiza D09/D11, preguntas, contratos, seguridad, clientes, ML, roadmap, skills y AP121–AP140. Conserva los 74 archivos y todas las skills. No implementa ni despliega; pruebas funcionales no ejecutadas.

# Cambios v1.8
- Confirma código LOGIN de 10 minutos, cinco intentos incorrectos por desafío, diez códigos de recuperación de un solo uso, recordatorios complementarios sin duplicados y destinatarios configurables por propietario.
- Actualiza requisitos, contratos, pruebas AP101–AP120, skills relevantes y roadmap; conserva decisiones pendientes y archivos anteriores.
- Documentación únicamente; no se implementó, entrenó, instaló ni desplegó. Pruebas funcionales no ejecutadas.

# Cambios v1.7
- Confirma segundo paso por correo, recuperación por códigos y procedimiento de identidad, Expo Push, cancelación automática de solicitudes pendientes de vínculo revocado con historial y recordatorios generales/personalizados.
- Añade CODIGO-CORREO-Y-RECUPERACION.md y EXPO-PUSH-Y-RECORDATORIOS.md; AP81–AP100 y actualizaciones transversales.
- Conserva preguntas restantes, 14 skills propias y seis selecciones externas; no implementación ni pruebas ejecutadas.

# Cambios v1.6
- Confirma finalización por todos los responsables, Resend, invitación de 48 horas, 2FA obligatorio y revocación con devolución al propietario.
- Añade FINALIZACION-Y-REVOCACION.md, SEGUNDO-FACTOR-Y-RESEND.md y AP61–AP80; actualiza módulos y preguntas.
- Conserva 14 skills propias y seis selecciones externas; no instala, implementa, entrena ni despliega. Pruebas de aplicación no ejecutadas.

# Cambios v1.5
- Confirma responsables múltiples con acuses independientes, verificación obligatoria e invitación por correo, edición/eliminación lógica de comentario propio con historial y privatización confirmada con retirada de asignaciones/acceso.
- Añade IDENTIDAD-E-INVITACIONES.md, PRIVATIZACION-Y-COMENTARIOS.md y AP46–AP60; actualiza contratos, permisos, seguridad, caché, UX, NLU, gobierno y roadmap.
- Mantiene 14 skills propias, seis selecciones externas y decisiones pendientes. No se implementó, entrenó, instaló ni desplegó; pruebas de aplicación no ejecutadas.

# Cambios v1.4
- Confirma varios asistentes por propietario, nuevo acuse tras modificación efectiva, restauración exclusiva del propietario, comentarios directos independientes y conversión explícita de privada a compartida antes de delegar.
- Actualiza permisos, arquitectura, seguridad, caché, contratos, NLU, UX, operación, roadmap y reglas de agentes; añade DELEGACION-Y-ACUSES.md y AP31–AP45.
- Conserva preguntas no resueltas, 14 skills propias y manifiesto de seis selecciones externas. No se implementó, entrenó, instaló ni desplegó; pruebas de aplicación no ejecutadas.

# Cambios v1.3
- Confirma toda modificación por asistente con aprobación previa del propietario original, lectura de agenda laboral compartida salvo privados, relaciones con varios propietarios independientes, notificaciones internas y push y eliminación lógica con historial.
- Alinea reglas Codex, ADR, permisos, producto, modelo lógico/API, caché, seguridad, voz/NLU, UX, operación y roadmap. Añade AISLAMIENTO-PROPIETARIOS.md y ELIMINACION-LOGICA.md; amplía aceptación AP01–AP30.
- Conserva pendientes (presupuesto, región, proveedor push, retención, casos límite, resto de decisiones); conserva 14 skills propias y manifiesto externo autorizado. No se implementó aplicación, instaló skill externa, entrenó ni desplegó.

# Cambios v1.2
- Mantiene 14 skills propias y las seis selecciones externas pendientes de instalación.
- Confirma D07/D08/D09/D10/D15; presupuesto y demás preguntas permanecen abiertos.
- Añade módulo producto/backend/pruebas de solicitudes, actualiza flujo, roadmap, seguridad, caché y NLU.
- PostgreSQL en EC2, Codex, commits de máximo 200 líneas, registro de propietario e invitación de asistente.
- No se instaló, entrenó, implementó, publicó ni desplegó código. Documentación únicamente.

## v1.50 — cierre de dominio, datos y API
- 15 decisiones de negocio aprobadas, modelo lógico consolidado, contratos REST candidatos, restricciones, transacciones y 45 casos AP1083–AP1127.
- Preservados los pendientes residuales P143–P148 y anteriores; siguiente bloque seguridad/privacidad. Sin implementación ni ejecución de pruebas.

## v1.51 — cierre de seguridad y privacidad
- 15 políticas aprobadas SP01–SP15, contratos candidatos de identidad, modelo lógico, amenazas, retención y 45 casos AP1128–AP1172.
- Pendientes P149–P154 y anteriores conservados; siguiente bloque infraestructura/operación. Sin implementación, revisión jurídica ni pruebas ejecutadas.

## v1.52 — consolidación infraestructura AWS y operación
- OP01–OP09 aprobadas; presupuesto AWS 18 USD/mes incluyendo impuestos y pruebas temporales; costos externos por aprobación independiente. RTO objetivo 8 h, instancia única condicional, crecimiento, protección de escrituras por RPO, avisos, mantenimiento, responsables y contención.
- Cuatro valores de dominio explícitamente pendientes; P155–P160 y anteriores no resueltos preservados. 36 casos AP1173–AP1208; siguiente v1.53 plan maestro y v2.0 consolidación. Sin aprovisionamiento, implementación ni pruebas ejecutadas.

## v1.53 — Plan maestro
- Repositorio privado existente previa auditoría (ruta pendiente), develop con merges autorizados y promoción a main por entregables; dos revisores humanos por designar antes de ML02. No repo ni herramientas creados/instalados.
- Plan maestro de 27 tareas, fichas individuales, dependencias, criterios, skills, prompts Codex, gates, clasificación de pendientes y preparación v2.0. AP1209–AP1228 documentados, no ejecutados.
- Preserva archivos, manifiestos, decisiones y preguntas anteriores. Sin implementación, entrenamiento, contratación o publicación.

## v2.0 — consolidación documental definitiva
- Compactar AGENTS, README y skills; cinco fuentes vigentes e índice, archivo histórico byte a byte de v1.53; clarificar conflictos y preservar P/AP.
- WBS, gates y prompts verificados estructuralmente; trazabilidad AP por rangos candidatos; prompt A01 solo lectura. Sin implementación, ejecución funcional, entrenamiento, instalaciones, repositorios ni infraestructura nuevos. Repositorio, autorizaciones y pendientes se conservan.
