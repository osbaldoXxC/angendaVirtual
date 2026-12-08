# Sesiones y reautenticación de aprobaciones — v1.25

> Consulta v2.0: `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Estado: reglas confirmadas y diseño técnico candidato; sin implementación. Ver D09/D10/D13 y P46–P48.

## Sesiones activas
- Máximo cinco sesiones activas simultáneas por cuenta. El cupo se verifica de modo concurrente en backend al crear una sesión completa tras LOGIN, no desde el cliente. No contar cada petición/refresh como nueva sesión. La sexta sesión exige selección explícita de una sesión anterior propia tras autenticar; revocar y crear en una transacción, nunca coexistir seis. Detalles de sesiones expiradas P47 pendientes.
- Consultar dispositivos/sesiones propios, última actividad y cerrar una sesión identificada remotamente. No exponer secretos, IP completa u otros metadatos no aprobados. Distinguir identificación descriptiva del dispositivo de una prueba de identidad. El usuario no administra sesiones de asistentes por ser propietario.
- Revocación transaccional de sesión y familia refresh, con validación del sid en endpoints, caché 304, NLU/propuestas, autorizaciones y sync; impedir renovar, reutilizar o confirmar operaciones con sesión revocada. Limpiar credenciales/caché cuando cliente recibe revocación; no prometer borrado remoto en un dispositivo desconectado. Offline móvil sigue limitado a siete días y purga al vencimiento; al reconectar, revalidar antes de exponer datos/sincronizar. No ampliar autorización offline mediante biometría. No afectar otros vínculos ni otras sesiones salvo política aprobada.
- Candidato de datos: sesiones con id, user_id, refresh_family_id, device_label, created_at, last_activity_at, revoked_at, expires_at; hashes de refresh, nunca tokens en texto plano. El secreto refresh es opaco, aleatorio y se persiste como SHA-256 (ver `apps/backend/src/refresh-token.ts`); al rotar, conservar estado suficiente para detectar reutilización y revocar la familia. La transacción de rotación sigue pendiente. Bloqueo transaccional por cuenta o mecanismo equivalente para cupo; auditar alta/cierre sin secretos. `last_activity_at` se actualiza en el servidor en cada validación exitosa del access token, como dato informativo; no produce timeout por inactividad. Los cinco cupos son por cuenta y no por propietario.

## Aprobación con reautenticación
1. Propietario original autenticado revisa el cambio exacto y confirma explícitamente (botón o voz inequívoca según canal). Si NLU, propuesta válida de cinco minutos.
2. Backend verifica vínculo del solicitante, estado pendiente, versiones y permisos; genera desafío de propósito APPROVAL para correo verificado mediante Resend. Ligado a actor, sid, solicitud, acción, payload/revisión y propuesta cuando exista. No enviar secretos o detalles de expediente en correo/logs.
3. El propietario introduce código en control seguro separado del chat y micrófono. No enviar al NLU/TTS/historial. Validar expiración, intentos, propósito y asociación; código/resultado de verificación de un solo uso, no transferible. APPROVAL comparte formato e intentos LOGIN: 8 caracteres mayúsculas/números sin O, 0, I, 1; máximo 5 errores. TTL propio 3 min; reenvíos propios APPROVAL: 60 s, máximo 2 por cuenta en 15 min, sin reiniciar errores (P46 para detalles restantes).
4. Revalidar sesión y propuesta, estado, versión, propietario/vínculo, visibilidad y conflictos en transacción de aprobación. Consumir comprobante y ejecutar atómicamente/idempotentemente; auditar solo metadatos autorizados, emitir aviso tras commit. Si expira propuesta de cinco minutos durante reautenticación, no aplicar ni extenderla; política de reinicio pendiente, requiere nueva propuesta confirmada.
5. Fallo, expiración, revocación, duplicado, correo no entregado o versión cambiada: no efectuar aprobación. Confirmación de voz no prueba identidad. No aprobar mediante código LOGIN u otro acto ni reutilizar comprobante.

Las aprobaciones preparadas offline son borradores; no se aplican en sincronización automática sin reautenticación online del propietario original. Rechazos de solicitudes no se reclasifican como aprobaciones; política de reautenticación de otros actos pendiente.

## Contratos candidatos (no aprobados como rutas)
- GET /auth/sessions: lista propia, metadatos mínimos y última actividad, sin tokens.
- POST /auth/sessions/:id/revoke: validar titular, CSRF web, idempotencia, revocar la familia correspondiente.
- POST /change-requests/:id/approval-challenge y POST /auth/challenges/:id/verify: iniciar/verificar propósito APPROVAL, no conceder acceso nuevo; resultado ligado al acto.
- POST /change-requests/:id/approve: exige comprobante válido y versión; mismo servicio para UI/NLU. No usar credenciales en URL.
- GET /nlu/conversations, DELETE /nlu/conversations/:id, DELETE /nlu/conversations: historial propio, borrado individual o total autenticado y protegido contra CSRF/IDOR; detalles de contrato y alcance de todo historial pendientes. No borrar citas ni auditoría. Deshabilitar lectura tras borrar y evitar reaparición por restauración; retención física de backups pendiente.

## Seguridad y verificación
Mantener advertencia NIST sobre correo y phishing; este diseño no afirma AAL2. Implementar comprobación de propósito y controles anti-replay, enumeración, carreras, filtración y fuerza bruta. No guardar secretos en LocalStorage, logs ni chat. AP435–AP458 son casos diseñados, no ejecutados. Ninguna instalación, cambio de código o despliegue autorizado por esta documentación.

## Actualización v1.24 — decisiones vigentes
- Access Token: 15 minutos desde emisión, validación de firma/claims y sesión vigente. Refresh Token: vida absoluta de 30 días desde emisión inicial de la familia, rotación obligatoria en cada renovación sin extender el vencimiento absoluto; revocación de familia y detección de reutilización. No emitir access con vigencia que sobrepase la autorización de sesión. Mantener cookies HttpOnly/Secure en web, access en RAM y refresh SecureStore en móvil. No confundir con permiso offline de 7 días.
- Sexta sesión: después de completar autenticación obligatoria, mostrar solo sesiones propias elegibles mediante contexto de alta restringido (no sesión de agenda). Exigir selección explícita de una anterior propia; revalidar y revocar su familia y crear la nueva sesión atómicamente bajo control de concurrencia por cuenta. En cancelación o fallo no sustituir sesión; nunca seis activas. Detalles de contexto restringido, expiración y metadatos P47 pendientes.
- APPROVAL: código independiente de LOGIN, 8 caracteres de mayúsculas/números sin O, 0, I, 1, máximo 5 intentos incorrectos por desafío y vigencia de 3 minutos desde emisión. Vincular a propietario original, sesión, acto, solicitud y revisión; si NLU, también propuesta vigente de 5 minutos. No reutilizar ni dictar códigos; no aprobar si cualquiera de los plazos vence. APPROVAL: 60 s entre reenvíos, máximo 2 reenvíos por cuenta en ventana móvil de 15 min, sin reiniciar intentos; vigencia del comprobante y límites adicionales P46 pendientes.

## Actualización v1.25 — decisiones vigentes
- Contraseñas: mínimo 12 caracteres, admitir frases (incluidos espacios), bloquear contraseñas comprometidas al registrar, cambiar o recuperar. No recortar ni truncar silenciosamente; no enviar contraseña en claro a terceros ni registrarla. Método de detección, longitud máxima compatible con frases, normalización Unicode y parámetros de hash pendientes; no inventar requisitos adicionales.
- Cambio o recuperación de contraseña: revocar TODAS las sesiones y familias refresh de la cuenta, incluida la actual; invalidar contextos de alta, desafíos/comprobantes y propuestas asociados a sesiones revocadas. Aplicar en transacción o mecanismo atómico equivalente con actualización de credencial; exigir LOGIN completo con código de correo. No modificar vínculos de otros propietarios ni sesiones de otras cuentas. Revalidación online antes de datos/caché/sync; dispositivos offline no reciben revocación instantánea y conservan el límite de 7 días y purga al vencimiento.
- No añadir vencimiento por inactividad online. Mantener access 15 min, refresh absoluto 30 días desde alta con rotación no extensiva, máximo 5 sesiones y revocación efectiva. Última actividad es informativa; no sustituye validación de sesión. No prolongar el plazo offline ni eliminar bloqueo local del dispositivo.
- APPROVAL: espera mínima de 60 s entre emisiones sucesivas por reenvío y máximo 2 reenvíos por cuenta en ventana móvil de 15 min, compartida entre sesiones y solicitudes; mantener 5 intentos erróneos acumulados por desafío. Rotar código, invalidar anterior y mantener TTL de 3 minutos para el nuevo código, sin ampliar propuesta NLU de 5 minutos. No retroceder contadores ni eludir bloqueo por reenvíos concurrentes. LOGIN conserva 120 s y 3/30 min, TTL 10 min. Límite global adicional de altas de desafíos, comprobante y recuperación tras bloqueo pendientes P46.

## Actualización v1.34 — decisiones vigentes
- Formularios web y móvil: React Hook Form con Zod y esquemas compartidos, validación de entrada/borradores según modalidad, errores accesibles y localizados; backend vuelve a validar todas las entradas y aplica autorización/reglas de negocio. No convertir errores, campos faltantes o valores inválidos en datos inventados. Conservar información solo en RAM web; en móvil operaciones offline exclusivamente por canal cifrado aprobado. Evitar doble envío, preservar confirmaciones, concurrencia y flujo de autorizaciones; no guardar tokens/OTP en stores, telemetría o formularios persistidos. Versiones y adaptadores a componentes UI pendientes.
- Cliente HTTP confirmado: Axios con núcleo compartido y adaptadores de plataforma; instancias/configuración separadas por contexto cuando corresponda. Web cookies HttpOnly con credenciales solo al origen API permitido, CORS explícito y CSRF según contrato; móvil access token en RAM y refresh en SecureStore. No enviar cookies, bearer ni cabeceras CSRF a hosts ajenos. Refresh single-flight por sesión, sin interceptar recursivamente el endpoint refresh, con un reintento autorizado como máximo y sin reejecutar mutaciones de resultado incierto sin verificar idempotencia/estado. Cancelar solicitudes y descartar respuestas tardías de contextos revocados; conservar ETag/304 después de autorización, claves de caché aisladas, backoff y errores normalizados. Redactar logs; no exponer configuración Axios, tokens ni cuerpos sensibles. Versión, timeouts, política de reintentos y errores exactos sujetos a contrato y prueba.
- Idiomas de la aplicación desde primera versión: español e inglés para web y móvil; internacionalizar interfaz, formularios, errores, fechas, calendario, estados, textos accesibles y mensajes del sistema dirigidos al usuario (incluidos avisos y correos según flujo). Códigos de API/estados/IDs estables no traducibles; textos de usuario, nombres, expedientes, categorías y modalidades personalizadas no se traducen automáticamente. Mantener AM/PM, semana inicia lunes y zona horaria según decisiones previas; localizar presentación sin modificar instantes ni autorizaciones. Recursos de traducción completos y pruebas en ambos idiomas; no exponer datos confidenciales en recursos, logs ni proveedores de traducción externos. v1.35 confirma i18next y react-i18next, español de México predeterminado modificable y preferencia independiente por dispositivo. Locale inglés en-US confirmado v1.36; mecanismo seguro de persistencia pendiente. NLU, STT y TTS inicialmente en español; inglés en una fase posterior, sujeto a evaluación y autorización. No prometer interpretación inglesa no validada; explicar limitación claramente en interfaz en inglés y conservar agenda manual.

## Actualización v1.51 — seguridad y privacidad
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Recuperación excepcional: Sin correo ni códigos: procedimiento manual por operador autorizado, comprobación de identidad, auditoría y ningún acceso antes de verificar. No usar datos de agenda como prueba suficiente ni comunicar su contenido. Evidencias admisibles, roles, separación de funciones, plazos, canales, impugnación y ejecución segura siguen pendientes; mantener flujo excepcional deshabilitado hasta aprobarlos.
- Códigos de recuperación: La regla histórica de entrega al completar registro queda supersedida. D1/D2 vigente requiere acción explícita autenticada después del primer LOGIN; la operación protegida devuelve los diez códigos una sola vez. La regeneración se rige por D3, abajo. No guardar texto claro ni registrar secretos.
- Cambio de correo: Exigir contraseña, código en correo anterior y verificación del correo nuevo; revocar todas las sesiones al confirmar cambio. Vincular desafío a cuenta, propósito y destino; no modificar hasta completar requisitos, controlar unicidad y concurrencia, no activar vínculo por coincidencia de correo. Sin correo anterior usar procedimiento excepcional, no bypass. TTL de desafíos específicos y tratamiento de invitaciones anteriores pendientes.
- Reautenticación sensible: Obligatoria para cambiar contraseña o correo, regenerar códigos, solicitar eliminar cuenta y otros actos críticos de identidad. Para regenerar códigos rige el comprobante D3 de cinco minutos y un uso, ligado a usuario/sesión/acción e invalidado al usarlo o cerrar/revocar sesión; exige contraseña actual y verificación reciente por correo. No reutilizarlo para otros propósitos ni extrapolar TTL APPROVAL. Otros actos y mecanismos siguen pendientes; validar actor y versión al commit.
- Segundo paso por correo: Mantener obligatorio para MVP, sujeto a revisión de riesgo antes de producción. Evaluar TOTP o passkeys posteriormente, sin adoptarlos todavía. Riesgos de phishing, compromiso de buzón y recuperación; no afirmar AAL2 NIST ni conformidad formal. Si riesgo no aprobado, bloquear producción afectada.
- Eliminación de cuenta: Permitir solicitud con reautenticación, eliminación controlada respetando obligaciones de conservación y relaciones con otros propietarios. Solicitud no equivale a borrado inmediato ni autoriza cascada sobre datos ajenos. Diseñar estado, verificación del alcance, revocación, desvinculación, cancelación/avisos, conservación justificada y reconciliación de backups antes de ejecutar. Plazos y reglas exactas de cada relación pendientes.
- Logout offline: Tras advertencia y confirmación, bloquear y purgar datos y claves locales inmediatamente, incluidos borradores no sincronizados, tokens almacenados y cachés. No depender de conexión para bloqueo/purga local ni afirmar revocación remota sin confirmación del servidor. Si falla limpieza, impedir lectura/uso y completar antes de acceso; reconciliación segura al reconectar pendiente.
- Segundo plano móvil: Bloquear inmediatamente al pasar a segundo plano y exigir desbloqueo seguro del dispositivo al volver; ocultar vista sensible y detener exposición de voz/notificaciones privadas. No extender sesión, vigencia offline ni recuperar datos revocados. Evaluar transiciones de permisos, llamadas y SO en dispositivos físicos; sin prometer ejecución cuando el SO suspende.

## Decisiones aprobadas D1/D2/D3 — 2026-12-06

D1/D2 fija cuotas de nuevas emisiones LOGIN de cinco por cuenta/30 min, 20 por
IP/15 min y 60 por IP/hora; desafío único vigente por cuenta/intento, 600 s,
cinco errores, reenvío inicial desde +120 s inclusive y hasta tres reenvíos
por cuenta/30 min, conservando fallos y vencimiento original. D2 enumera rutas
de referencia para LOGIN y recuperación sin aprobar sus payloads. Tras primer
LOGIN, los códigos de recuperación requieren acción explícita de inicialización
desde sección autenticada; la respuesta protegida los presenta una sola vez.
Esto supersede entrega al registrar y cualquier lectura de presentación
automática tras LOGIN.

D3: regenerar exige sesión vigente, contraseña actual y verificación reciente
por correo. Emitir comprobante opaco, criptográficamente seguro y de un solo
uso, con TTL de cinco minutos, ligado a usuario, sesión y acción; invalidarlo
al consumirlo o revocar/cerrar la sesión, y no registrarlo. Aplicar límites de
intentos y reenvíos. Emitir los diez nuevos códigos atómicamente y retirar el conjunto
anterior solo tras completar con éxito. El paso por correo no es MFA conforme
a NIST. Contratos detallados y límites operativos adicionales siguen por
concretar. Véase [decisión canónica](SEGUNDO-FACTOR-Y-RESEND.md#decisiones-aprobadas-d1d2d3--2026-12-06).

### Evidencia de concurrencia D3

Verificación local dirigida de AP1132 y AP1133, base
`41bdb7ab554820c1d3f4d39a03f024c8deb264f3` con el cambio de pruebas de A04.
Windows, Node 24.22.3 y PostgreSQL 18.7 sintético, con las 17 migraciones
aplicadas. `pnpm test:integration apps/backend/tests/recovery-reauth.integration.test.ts -t "serializes regeneration"`
dio PASS en los dos escenarios. Si un consumo previo mantiene el bloqueo
del código anterior, la regeneración con comprobante vigente espera y
reemplaza el conjunto. Si el comprobante vence durante esa espera, el
consumo anterior se conserva y se rechaza la regeneración sin retirar el
conjunto ni consumir el comprobante. Evidencia parcial del servicio, con
cobertura, frontera HTTP y CI pendientes de verificación de módulo.
