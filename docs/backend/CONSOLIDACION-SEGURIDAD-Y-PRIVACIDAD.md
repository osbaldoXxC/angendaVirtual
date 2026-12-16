# Consolidación de seguridad y privacidad — v1.51

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** H5 se ratifica como diseño. Iniciar los diez códigos mediante acción autenticada explícita tras el primer LOGIN. Verificar el registro devuelve 204 sin sesión. Para APPROVAL consumir una vez, dentro de la transacción y sin comprobante transferible. La excepción manual y la eliminación de cuenta requieren completar P149 y P152 antes de activarse. Sin datos reales. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.


Estado: políticas funcionales confirmadas; diseño técnico condicionado y sin ejecución. No declara cumplimiento legal ni de NIST.

## 1. Políticas canónicas
### SP01 — Recuperación excepcional
Sin correo ni códigos: procedimiento manual por operador autorizado, comprobación de identidad, auditoría y ningún acceso antes de verificar. No usar datos de agenda como prueba suficiente ni comunicar su contenido. Evidencias admisibles, roles, separación de funciones, plazos, canales, impugnación y ejecución segura siguen pendientes; mantener flujo excepcional deshabilitado hasta aprobarlos.

### SP02 — Códigos de recuperación
Entregar 10 códigos de un solo uso al completar registro seguro; regeneración con reautenticación invalida todos los anteriores atómicamente. Generación/verificación segura, no guardar texto claro ni registrar en logs; no habilitar sesión evitando los pasos de identidad. Formato, almacenamiento y recuperación concreta siguen sujetos a auditoría.

### SP03 — Cambio de correo
Exigir contraseña, código en correo anterior y verificación del correo nuevo; revocar todas las sesiones al confirmar cambio. Vincular desafío a cuenta, propósito y destino; no modificar hasta completar requisitos, controlar unicidad y concurrencia, no activar vínculo por coincidencia de correo. Sin correo anterior usar procedimiento excepcional, no bypass. TTL de desafíos específicos y tratamiento de invitaciones anteriores pendientes.

### SP04 — Verificación inicial
Vigencia de 24 horas desde emisión del desafío de registro, reloj del servidor; denegar a partir del vencimiento, aunque tarea de limpieza no corra. No confundir con invitación 48 h, LOGIN 10 min ni APPROVAL 3 min. Reenvío, formato y cuotas específicos pendientes.

### SP05 — Reautenticación sensible
Obligatoria para cambiar contraseña o correo, regenerar códigos, solicitar eliminar cuenta y otros actos críticos de identidad. Mantener aprobación de citas con su código independiente; no extrapolar TTL APPROVAL ni reutilizar comprobantes a otros propósitos. Matriz de actos adicionales, mecanismo y vigencia exacta pendientes; validar actor y versión al commit.

### SP06 — Segundo paso por correo
Mantener obligatorio para MVP, sujeto a revisión de riesgo antes de producción. Evaluar TOTP o passkeys posteriormente, sin adoptarlos todavía. Riesgos de phishing, compromiso de buzón y recuperación; no afirmar AAL2 NIST ni conformidad formal. Si riesgo no aprobado, bloquear producción afectada.

### SP07 — Administrador técnico
Sin acceso ordinario al contenido de agendas, conversaciones ni expedientes. Gestión de infraestructura y métricas minimizadas no otorga rol de propietario ni acceso a contenido. No crear acceso excepcional implícito ni rol de lectura global; operador de recuperación limitado a evidencia de identidad. Revisar accesos de DB, backups, logs, soporte y herramientas.

### SP08 — Datos jurídicos
Permitir solo datos necesarios después de revisión jurídica, política de privacidad y controles de seguridad aprobados. Desarrollo, staging, pruebas, dataset y evidencias con datos ficticios; no introducir datos reales por inferencia. Determinar obligaciones, responsables, base de tratamiento, avisos, derechos y medidas antes de producción; sin declaración de cumplimiento jurídico.

### SP09 — Eliminación de cuenta
Permitir solicitud con reautenticación, eliminación controlada respetando obligaciones de conservación y relaciones con otros propietarios. Solicitud no equivale a borrado inmediato ni autoriza cascada sobre datos ajenos. Diseñar estado, verificación del alcance, revocación, desvinculación, cancelación/avisos, conservación justificada y reconciliación de backups antes de ejecutar. Plazos y reglas exactas de cada relación pendientes.

### SP10 — Retención de relaciones de cita
Conservar comentarios, solicitudes y acuses mientras exista la cita y aplicar purga asociada, salvo obligación de conservación justificada. Incluye fase de eliminación lógica 90 días y no modifica caducidad de solicitud 7 días ni auditoría 365 días. Separar conservación legal restringida de contenido operativo; definir evidencia, autoridad, alcance, plazo y eliminación final. No borrar evidencia de otros propietarios arbitrariamente.

### SP11 — Historial NLU
30 días individuales desde creación servidor de cada mensaje; nuevas interacciones, títulos y edición no extienden plazo. Conservar eliminación anticipada individual/conversación o total y prohibición de exportación; no devolver mensajes vencidos aunque job no corra. No rehidratar contexto, títulos o derivados a partir de historial expirado; limpieza de referencias y backups pendiente de diseño.

### SP12 — Logout offline
Tras advertencia y confirmación, bloquear y purgar datos y claves locales inmediatamente, incluidos borradores no sincronizados, tokens almacenados y cachés. No depender de conexión para bloqueo/purga local ni afirmar revocación remota sin confirmación del servidor. Si falla limpieza, impedir lectura/uso y completar antes de acceso; reconciliación segura al reconectar pendiente.

### SP13 — Segundo plano móvil
Bloquear inmediatamente al pasar a segundo plano y exigir desbloqueo seguro del dispositivo al volver; ocultar vista sensible y detener exposición de voz/notificaciones privadas. No extender sesión, vigencia offline ni recuperar datos revocados. Evaluar transiciones de permisos, llamadas y SO en dispositivos físicos; sin prometer ejecución cuando el SO suspende.

### SP14 — Privacidad vocal inicial
Todos los controles de lectura de nombres, expedientes, direcciones, horarios y motivos deshabilitados inicialmente hasta autorización explícita. Configuración previa obligatoria; filtrar antes de sintetizar incluso TTS local, no leer secretos nunca. Permiso de micrófono no autoriza lectura. Cambios, sincronización y efectos sobre reproducción en curso requieren pruebas.

### SP15 — Consentimiento push
Solicitar permiso explícito; si denegado, retirado o no concedido, mantener avisos internos sin bloquear uso de agenda. No registrar/enviar push sin permiso vigente; payload neutro, revalidar destinatario y preferencias. Alcance web, momento de solicitud y manejo técnico de tokens/revocación pendientes.

## 2. Contratos de identidad candidatos (no fijan nombres definitivos)
Todas las rutas protegidas validan identidad, sesión, propósito, pertenencia y autorización en servidor. Contratos Zod en A01; errores neutros ante enumeración, requestId, no OTP/secretos/PII en logs ni respuestas de diagnóstico. Usar reloj de servidor y transacciones; no confiar en identificadores del cliente. No incluir accesos alternativos por NLU, REST genérico, refresh, caché o deep link.

| Operación candidata | Entrada y gate | Efecto y condición |
|---|---|---|
| POST /auth/verify-registration | desafío ligado a cuenta y correo, no vencido | verificar una vez; completar registro seguro antes de entregar códigos; no sustituye LOGIN |
| POST /auth/recovery/start | respuesta neutra, ruta códigos o excepcional | no concede sesión; soporte no consulta agenda |
| POST /auth/recovery/verify | evidencia según protocolo aprobado | consumo atómico; no declarar aprobado si falta verificación; revocación y nuevo login según recuperación |
| POST /auth/recovery-codes/regenerate | sesión y reautenticación válida para acto | invalidar conjunto anterior y entregar nuevo conjunto de 10 una única vez |
| POST /auth/email-change/start | contraseña y reautenticación específica | desafío al correo anterior, sin cambio efectivo |
| POST /auth/email-change/confirm | código anterior válido, verificación nueva, autorización vigente y unicidad | transacción de cambio y revocación total; nuevo login |
| POST /auth/password/change | reautenticación y política de contraseña | cambio y revocación total; nuevo login |
| POST /account/deletion-requests | reautenticación específica | crear solicitud controlada, no ejecutar borrado indiscriminado |
| GET /conversations/:id/messages | solo titular, filtro temporal previo a paginación | no devolver mensajes vencidos ni derivados prohibidos |
| PATCH /preferences/voice | titular, consentimiento explícito por tipo | estado inicial todo deshabilitado; no sintetizar campos no permitidos |
| PATCH /preferences/push | titular y permiso del SO vigente | desactivar push sin afectar avisos internos |

Nombres, métodos, DTO y mecanismos de comprobante son candidatos; no asignar nuevos TTL por analogía. La operación de logout local offline es independiente de la confirmación de revocación remota.

## 3. Modelo lógico y atomicidad (candidato)
| Agregado lógico | Invariante y evidencia |
|---|---|
| IdentityChallenge | propósito separado (registro, LOGIN, APPROVAL, cambio de identidad, recuperación); sujeto, destino ligado, expiración servidor, consumo único, cuotas por propósito; sin texto claro en DB ni logs |
| RecoveryCodeSet | cuenta, generación, diez entradas iniciales, consumo individual y revocación conjunta; ningún conjunto anterior válido después de regeneración |
| RecoveryCase | operador autorizado, estado y trazabilidad mínima; evidencias restringidas; sin licencia para consultar agendas; sesión inaccesible antes de verificación |
| EmailChange | dirección anterior/nueva ligadas a desafío; unicidad revisada al commit; actualización y revocación de familias de sesiones atómicas o fail-closed |
| AccountDeletionRequest | actor, estado, alcance evaluado, reautenticación y auditoría; sin cascade cruzado ni borrado hasta resolución de conservación |
| EventRelatedHistory | propietario/evento/vínculo y revisión; retener mientras cita exista, purga asociada con excepción legal documentada; sin ampliar acceso histórico al recompartir |
| ConversationMessage | titular, conversación, createdAt inmutable, vencimiento por mensaje; filtros previos a respuestas, búsqueda y conteos |
| VoicePreference / PushConsent | titular, valores explícitos, vigencia y auditoría mínima; default vocal off; consentimiento push independiente de avisos internos |
| OfflineWorkspace | cuenta/propietario/instalación y vigencia original; bloqueo inmediato y purga segura al logout local; no reabrir por restauración del SO |

Carreras: regenerar/consumir código; cambiar correo/refresh/invitación; revocar/acceder a caché; borrar cuenta/editar cita ajena; purga/restaurar; expiración/lectura del mensaje; quitar consentimiento/entregar push. Probar transacciones, outbox, revalidación antes de entrega y bloqueo ante incertidumbre. No almacenar secretos en logs/auditoría. Diseñar retención de evidencia de recuperación y borrado antes de producción; no fijar plazos nuevos.

## 4. Threat model incremental
| Amenaza | Control obligatorio y riesgo residual |
|---|---|
| Ingeniería social a operador | protocolo verificado, mínimo privilegio, sin agenda como prueba; aprobación pendiente |
| Replay de código o carrera regeneración | consumo único y revocación atómica; hashes/criptografía auditados |
| Secuestro por cambio de correo | contraseña + correo previo + verificación destino; sesiones revocadas; correo comprometido sigue riesgo |
| Confusión de propósitos OTP | separar desafíos, no transferir LOGIN/APPROVAL; sin secretos en NLU |
| Operador o admin curioso | acceso ordinario a contenido denegado, segregación y logs mínimos, controlar DB y backups |
| Datos jurídicos en pruebas/ML | datos ficticios; revisión previa a producción y no exportar conversaciones privadas |
| Eliminación cruzada o resurrección en restore | alcance por propietario, conservación justificada, conciliación antes de servir |
| Historial expirado visible por cache o título | filtro temporal previa autorización; derivados no deben filtrar contenido; job no es único control |
| Dispositivo robado, app switcher o audio activo | bloqueo inmediato, protección de vistas y desbloqueo de sistema; limitaciones SO deben probarse |
| Logout desconectado con datos pendientes | advertencia, confirmación, purga local y claves; no prometer revocación remota inmediata |
| Lectura vocal o push sin consentimiento | valores vocales off, permisos explícitos, entrega neutra y revalidación; avisos internos disponibles |

## 5. Política de retención consolidada
| Datos | Regla vigente |
|---|---|
| Cita eliminada | 90 días antes de purga controlada |
| Comentarios, solicitudes y acuses | mientras exista cita, purga asociada salvo conservación justificada; solicitud caduca a 7 días independientemente |
| Mensajes NLU | 30 días desde creación individual, borrado anticipado permitido |
| Valoraciones NLU | 30 días según política previa; anclaje exacto pendiente |
| Auditoría | 365 días, minimizada e independiente del contenido |
| Logs operativos | 15 días |
| Backups PostgreSQL | 30 días, reconciliar supresiones/revocaciones antes de habilitar restauración |
| Audio | eliminación inmediata en éxito/error/cancelación; buffers acotados RAM |
| Snapshot offline | máximo 7 días desde validación exitosa; logout confirmado purga incluso antes |
| Cuenta/evidencia recuperación | plazos y alcance pendientes de análisis jurídico y seguridad |

No exigir eliminación física instantánea de copias inmutables sin mecanismo aprobado. Restringir acceso a copia conservada, registrar justificación y resolver expiración/reconciliación. No usar conservación legal como permiso ordinario. No confundir plazos de vigencia con retención.

## 6. Gates de cierre antes de producción
- Protocolos de identidad y eliminación aprobados, amenazas revisadas, pruebas transaccionales y negativas; validar reautenticación y riesgo residual correo. No afirmar AAL2.
- Revisión jurídica aplicable y política de privacidad aprobadas antes de introducir datos reales; desarrollo exclusivamente ficticio.
- Evidencia de mínimo privilegio e inexistencia de accesos ordinarios administrativos al contenido, control de backup/restore y logs.
- Pruebas en dispositivos físicos del bloqueo, purga, SO y permisos; comprobar filtros vocales y push.
- Mantener bloqueo de vulnerabilidades reales altas/críticas; auditoría de falsos positivos y 80% de cobertura por métrica con escenarios críticos obligatorios.
- Los pendientes P149–P154 y anteriores se conservan, bloqueando módulos afectados no todo el proyecto; siguiente bloque v1.52 infraestructura/operación. Ninguna instalación, prueba, publicación, revisión jurídica ni despliegue ejecutados.

## Actualización v1.52 — infraestructura y operación
v1.52 — decisiones OP01–OP09 vigentes; referencia canónica: `docs/operacion/CONSOLIDACION-INFRAESTRUCTURA-Y-OPERACION.md`. Las referencias históricas incompatibles se interpretan según esta versión. No se han ejecutado pruebas ni contratado recursos.
- **OP05 — Pérdida de protección RPO:** RPO objetivo máximo 1 hora. Cuando no pueda demostrarse protección recuperable externa reciente, bloquear nuevas escrituras de negocio y mantener solo consultas autorizadas cuando sean seguras hasta recuperar protección. Evaluar punto duradero consistente y cadena de backup/WAL verificable, no antigüedad de último objeto. No encolar ni confirmar mutaciones, aprobaciones, sincronizaciones o reintentos como si se hubieran aplicado; no retornar 304 ni lecturas si seguridad no puede comprobarse. Mantener contención, revocación y bloqueo de acceso como controles de seguridad, sin reabrir escrituras ordinarias; diseño de evidencia durable de seguridad y operaciones indispensables para reparar protección pendiente. Restablecer escrituras únicamente tras comprobar protección, integridad y autorización operativa; alertar y auditar sin secretos. Umbrales preventivos, señal, reloj, gates transaccionales y excepciones técnicas requieren diseño y pruebas.
- **OP08 — Responsabilidad:** Un administrador técnico autorizado y responsable suplente designado antes de producción. Identidades, canales, escalamiento, horarios de disponibilidad, permisos y pruebas de handover pendientes. Cuentas individuales, mínimo privilegio, sin acceso ordinario a agendas/expedientes/conversaciones ni credenciales compartidas. Si falta suplente o procedimiento verificable, no habilitar producción.
- **OP09 — Contención:** Aprobar previamente procedimientos de contención reversibles; exigir autorización específica para restauraciones y cambios destructivos. Registrar alcance, responsable, motivo, condiciones de activación, expiración/rollback, evidencia y escalamiento. No interpretar aprobación de política como aprobación de procedimiento ejecutable ni de Terraform apply, destroy, borrado, deploy o restauración. Contención no debe omitir controles de seguridad ni ampliar acceso; procedimientos concretos y autorizadores pendientes.
