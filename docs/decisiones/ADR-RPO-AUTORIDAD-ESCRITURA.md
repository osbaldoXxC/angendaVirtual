# ADR R · Autoridad durable de escritura y recuperación

**Diseño ratificado el 2026-12-15 por el propietario. Implementación futura en [T-032](../../TASKS.md#t-032--seguridad--autoridad-durable-de-escritura).** · Base c6dc180 · OP04, OP05, OP06 y OP09 · P13, P51, P54, P60, P143, P158, P159 · G02, G04, G06, G07 y G11

Responsable propuesto del diseño y entorno local, máquina A con I01. Responsable de la integración SQL y backend, titular de un ticket dedicado de seguridad por asignar. Revisión independiente del contrato transaccional por el responsable de A03/A04. I02 conserva la validación integral. La reapertura productiva corresponde a operador designado con autorización específica. Ninguno queda designado por este documento.

**Estado operativo.** Mantener la denegación por defecto hasta que cada consumidor implemente y pruebe el mecanismo de confirmación. El propietario autorizó exigir WAL y decisión en custodia independiente antes de responder éxito. La vigencia preventiva, frecuencia, tiempos y márgenes son hipótesis de ensayo. El objetivo de 1 h y el RTO de 8 h se conservan. [Ratificación y límites](../gobierno/RATIFICACION-2026-12-15.md).

## Problema comprobado

En `apps/backend/src/rpo-write-authority.ts` `holdRpoWriteAuthority(tx)` adquiere `FOR SHARE` sobre la fila singleton y devuelve siempre falso. `revokeRpoWriteAuthority(tx)` toma `FOR UPDATE`, incrementa la generación y registra hora de revocación del servidor. La migración `apps/backend/prisma/migrations/20261211000400_rpo_write_authority/migration.sql` crea una fila inicialmente revocada, con generación no negativa. `schema.prisma` L1068–1073 la refleja. No hay concesión verificable en esa función. La búsqueda de llamadas directas a revocar en el backend solo encontró la definición. Los dobles positivos de pruebas como `apps/backend/tests/nlu-civil-creation.test.ts` L359 y L372 no habilitan escrituras reales.

La barrera alcanza 46 invocaciones directas en 36 archivos de origen, incluidas altas de citas, aprobaciones, cola, avisos y etiquetas de sesión. Su presencia no demuestra cobertura completa de todas las mutaciones. T-007 registró un ensayo local de copia física, WAL y recuperación a un punto nombrado en ARM64 emulado. `docs/operacion/A03-EVIDENCIA.md` documenta RPO local de 12 818 ms y RTO local de 8 574 ms para ese escenario. No demuestra custodia externa continua, recuperación de toda la operación ni un permiso de escritura.

## Decisión ratificada

Mantener el bloqueo por defecto. Un verificador autorizado fuera del proceso de la aplicación inspecciona copias y WAL y emite una atestación durable verificable. PostgreSQL conserva el estado serializado de admisión. La aplicación solo lo consulta dentro de la transacción real. Definir permisos separados para observar, emitir, revocar, autorizar reapertura y consumir. Ningún token de cliente, resultado ML, variable de entorno, caché Redis, indicador persistido aislado o modo de depuración puede conceder autoridad.

|Entorno|Prueba admisible|Respuesta por defecto|
|---|---|---|
|Pruebas unitarias|Dobles solamente en pruebas aisladas. Integración real con PostgreSQL desechable y verificador de prueba segregado.|Denegar si la identidad de prueba no coincide. Nunca usar un positivo simulado como evidencia G11.|
|Desarrollo ficticio|Instancia y repositorio local de copias separados, volumen y credenciales distintos del clúster, atestador exclusivo de desarrollo, control de acceso y lectura de retorno. Ensayo PITR en destino desechable.|Exigir la misma validación de cadena y tiempo. Una copia en el mismo host conserva riesgo común y solo sirve para el alcance local propuesto.|
|Producción|Repositorio externo privado cifrado e independiente, ancla externa de época y revocación, identidad de producción y aprobación operativa expresa. S3 previsto y pgBackRest sujeto a evaluación.|Rechazar atestaciones locales y de prueba, dominio desconocido o almacenamiento no independiente. Presupuesto, G11, riesgo y publicación mantienen sus condiciones.|

### Evidencia y ciclo de vida

1. **Vincular la identidad.** Registrar identificador de despliegue administrado fuera del respaldo, entorno, base, identificador de sistema del clúster, línea temporal PostgreSQL y su ascendencia, repositorio y clave de verificación admitida. Una restauración, clonación, promoción o pérdida de continuidad exige una época nueva fuera de la base restaurada. No confiar solo en identidad física o en una copia de la fila.
2. **Comprobar la cadena.** Leer del repositorio de destino el manifiesto autenticado de una copia base completa y utilizable, comprobar integridad y que la cadena retenida cubre 30 días cuando corresponda. Validar segmentos continuos desde el punto requerido de la base, orden, tamaños, hashes, historial de timelines y capacidad de lectura y descifrado. Incluir segmentos necesarios aunque precedan el borde de retención. Una copia diaria no satisface por sí sola el RPO.
3. **Demostrar tiempo recuperable.** Crear en el futuro un marcador técnico mínimo y fechado por el servidor, sin efectos de negocio, con identificador de generación y posición WAL posterior al commit del marcador. Confirmar que el archivo de destino cubre esa posición y todo lo anterior. Usar como punto conservador la hora comprobable anterior o igual a ese commit. Si no hay tráfico, solicitar archivado controlado para obtener el punto. Si falla la prueba, no avanzar la hora. Verificar por replay aislado inicial, tras cambio de cadena, ante anomalías y en ensayos periódicos. No usar la fecha del último objeto ni el reloj del cliente.
4. **Emitir y conservar.** Atestación autenticada e inmutable con identidad anterior, época, generación, secuencia monotónica, hash de base y cadena, posición y tiempo recuperables, hora de observación, vencimiento, emisor, versión de política y referencia a ensayo. Guardar digest y datos mínimos de decisión en PostgreSQL. Proteger fuera del dominio de restauración el último número admitido, revocaciones, borrados y cambios de acceso que deberán reconciliarse. Separar claves y permisos. No almacenar secretos, audio o contenido de citas en evidencia.
5. **Instalar o renovar.** Verificador exclusivo bajo bloqueo de actualización. Exigir correspondencia con época externa y generación actual, atestación íntegra, secuencia estrictamente superior y punto no regresivo. Un duplicado nunca alarga el permiso. Solo renovar un estado activo sano. De revocado a activo exigir revisión de causa, cadena reconstruida, autorización operativa de ese entorno y atestación nueva. El arranque no concede permisos.
6. **Revocar.** Cerrar admisión ante primera señal no fiable. Registrar la denegación en el control independiente, adquirir bloqueo exclusivo, incrementar generación, invalidar evidencia y auditar. Si la base o el diario externo no están disponibles, mantener denegación y aislamiento hasta reconciliar ambos. La caída del verificador no congela la vigencia. La revocación no se revierte por reinicio ni restore.

### Vigencia y límites de una transacción

**Parámetros candidatos para ensayo local**, sin valor de umbral productivo aprobado. Verificar cada 5 min, exigir evidencia de menos de 10 min, advertir a 30 min de antigüedad del punto recuperable y cerrar preventivamente a 45 min. Límite absoluto aprobado de 60 min. Reservar dentro de las ventanas el tiempo de preparación y publicación, deriva observada, latencia de señal y margen de incertidumbre. Calibrar con fallos inducidos y conservar el límite preventivo de admisión.

Para el ensayo local, la fecha límite candidata es el mínimo entre vencimiento firmado, observación más 10 min, punto recuperable más 45 min y vigencia de los controles independientes. Exigir que hora de servidor más incertidumbre y margen previsto para publicar sea estrictamente anterior al límite. Volver a comprobar la vigencia al admitir la decisión. Rechazar fechas futuras incoherentes, saltos de reloj o señales incompletas. El verificador usa reloj monotónico para continuidad y contrasta la hora del servidor. Leer hora real tras esperas, sin reutilizar el instante de inicio de la transacción.

- Validar identidad y admisión preliminar. En una transacción corta, adquirir primero el bloqueo de autoridad y revalidar actor, sesión, vínculo, dueño, versión, propósito e idempotencia antes de preparar la escritura, auditoría y outbox. Las preparaciones se mantienen invisibles mientras falte la decisión protegida. Las esperas de base y custodia conservan límites operativos.
- Verificar en la custodia independiente la copia y el WAL que cubren la preparación. Vincular la decisión a la identidad, época, generación, petición, GID, XID, posición y huella de WAL. El publicador autentica la decisión; un custodio con clave distinta verifica el alcance y confirma lectura de retorno de la publicación. La vigencia, secuencia y revocación se ordenan en el registro independiente.
- Responder éxito solo después de verificar ambas firmas, la vigencia y que la decisión durable corresponde a la escritura solicitada. Aplicar el commit en PostgreSQL conforme a esa decisión y verificar el resultado que la ruta devuelve. Conservar el RPO de una hora. La garantía se basa en que la escritura ya puede recuperarse desde la custodia antes de responder, incluso si el commit local tarda o su respuesta se pierde.
- Al iniciar revocación, cortar nuevas entradas. Las decisiones y la revocación se tienen que serializar: una decisión durable anterior sigue siendo reconciliable; con generación revocada o caducada no se puede publicar una decisión nueva. Una preparación sin decisión conserva su incertidumbre hasta resolverla con el registro independiente. Con custodia no verificable o estado incierto, restringir lecturas y consumidores afectados, no despachar el outbox y no responder éxito. Reintentar por clave idempotente sin reaplicar efectos.
- Sin protección, rechazar nuevas mutaciones, aprobaciones, comandos, sincronizaciones, encolado y despacho. Proponer error temporal neutro compatible con cada contrato, sin falso éxito. Lecturas y 304 exigen autorización verificable actual. Si también es dudosa la seguridad, denegar acceso afectado. No convertir el bloqueo en un modo offline alternativo.
- Permitir solo contención y reparación mínima bajo rol y protocolo propios. Mantener revocación de sesiones, bloqueo y constancia durable de bajas. Si no se pueden acreditar, aislar el ámbito. El marcador técnico no modifica citas ni emite avisos. Tras recuperación reconciliar permisos, borrados, caducidades y efectos inciertos antes de abrir. No reenviar avisos vencidos. En citas futuras autorizadas, deduplicar y comprobar entrega anterior.

## Pruebas y criterios de aceptación para el ticket futuro

|Caso|Evidencia exigida|
|---|---|
|Arranque, fila ausente, evidencia corrupta, repositorio inaccesible, verificador caído|Ninguna mutación admitida, motivo depurado y alerta. Verificar que no quede outbox, acuse o aprobación parcial.|
|Base alterada, segmento intermedio ausente, timeline incorrecto, marcador más allá del WAL recuperado|Denegación aun con objeto reciente. Restaurar en aislamiento para demostrar detección y recuperación.|
|Caducidad, reloj atrasado, hora futura, bloqueo prolongado, red lenta, sin tráfico|Probar antes, en y después de cada borde. Denegar una decisión nueva si la espera agotó margen. Reconciliar las decisiones durables ya registradas.|
|Dos escritores, revocador, reconexión y renovación simultánea|Probar con conexiones SQL independientes ambas órdenes, rollback y ausencia de escrituras posteriores bajo generación anterior.|
|Repetición de atestación, emisor equivocado, clon y restauración de autoridad antigua|Rechazo cruzado entre los tres entornos, secuencia monotónica y época externa renovada.|
|Ruta positiva mínima|Una ruta real debe confirmar una cita ficticia solo después de verificar el WAL y la decisión desde custodia independiente. Probar ausencia, alteración, caída y caducidad, revocación en ambas órdenes y reintento idempotente. Restaurar y reconciliar la escritura confirmada.|
|Cobertura funcional|Matriz de llamadas directas y caminos sin guard, incluidos workers, acceso SQL, APIs, avisos, sesión, sync y NLU. Clasificar negocio, lectura, contención y reparación. Verificar autorización incluso en 304.|
|PITR y continuidad|Recuperar sitio aislado, reconciliar bajas y mensajes expirados, simular envío incierto. Medir pérdida desde último punto recuperable hasta incidente y RTO desde incidente hasta agenda manual segura autorizada. Incluir detección y escalamiento.|
|Producción|Ensayo cada 15 días, RPO ≤1 h y RTO ≤8 h con evidencia del entorno aplicable, custodia externa, presupuesto y operadores. Un fallo conserva G11 pendiente.|

Cada caso requiere AP concretos verificados contra el catálogo, SHA, versión, topología, reloj, comando, resultado, tiempos y responsable. Contrastar AP1153–1155 mencionados en la evidencia A03 antes de asignarlos. La ratificación no acredita estas pruebas. La evidencia histórica conserva su propio alcance.

## Superficie futura y dependencias

- Ticket de seguridad **T-032** vinculado a T-007 y T-008 integrados y al contrato local de I01. No exigir SKU o DNS para el ensayo ficticio. Delimitar `apps/backend/src/rpo-write-authority.ts`, `apps/backend/src/rpo-evidence.ts`, `apps/backend/tests/rpo-*.test.ts`, `infra/recovery/local/**` y `docs/operacion/runbooks/autoridad-rpo.md`. Rutas delimitadas y ratificadas para T-032. La aprobación del diseño no autoriza implementar ni reclamar el ticket en esta fase. Mantener una sola titularidad de la verificación y coordinación con T-029.
- Reservar `apps/backend/prisma/schema.prisma` y una migración aditiva nueva en `apps/backend/prisma/migrations/**` con ambos leases. No editar la migración histórica. Composición HTTP y tipos exportados solo si hacen falta, con ruta y lease explícitos. Adaptar consumidores en sus propios tickets tras revisión de contratos.
- El cierre local requiere pruebas positivas y negativas, recuperación reproducible y revisión independiente. La integración real de A05, A06, S02 y ML08 depende de esta barrera donde haya escritura. Sus cortes puros continúan por separado. I02 verifica G11. Activación, cambios de permisos, secretos, restauración real y gasto quedan fuera.
- Descartar el interruptor local, un timestamp aislado y una consulta previa al inicio de la transacción. No prueban integridad, entorno ni revocación concurrente. Exigir AWS para toda prueba local mezclaría la certificación operativa con la ingeniería de desarrollo. Coste del diseño ratificado, más custodia de evidencia, latencia de verificación y riesgo de indisponibilidad conservadora. Si el verificador falla, se mantiene el bloqueo y se revoca la generación, sin destruir el registro.

### Inventario estático de llamadas

Rutas relativas a `apps/backend/` en c6dc180. Solo lectura. No son una lista de permisos de edición.

|Archivo|Líneas|
|---|---|
|`src/appointment-assignment-removal.ts`|80|
|`src/appointment-assignments.ts`|79|
|`src/appointment-change-requests.ts`|141, 279|
|`src/appointment-comments.ts`|197|
|`src/appointment-completion.ts`|118|
|`src/appointment-privacy.ts`|143, 307|
|`src/appointment-soft-delete.ts`|138|
|`src/approval-challenges.ts`|446|
|`src/approval-text-mutation.ts`|100|
|`src/assignment-acknowledgments.ts`|181|
|`src/assignment-completion.ts`|123|
|`src/assignment-reminder-confirmation.ts`|125|
|`src/assistant-invitations.ts`|83, 157|
|`src/categories.ts`|72, 189, 267|
|`src/civil-appointment-dates.ts`|76|
|`src/civil-appointment-deletion.ts`|64|
|`src/civil-appointment-edit.ts`|90|
|`src/civil-appointment-privacy.ts`|69|
|`src/civil-appointment-service.ts`|107|
|`src/civil-cancellation.ts`|58|
|`src/civil-completion.ts`|61|
|`src/civil-historical-correction.ts`|78|
|`src/civil-series-drafts.ts`|63, 203, 279|
|`src/custom-modalities.ts`|72|
|`src/delegated-appointment-create.ts`|67|
|`src/delegated-civil-create.ts`|54|
|`src/general-reminder-preferences.ts`|57|
|`src/historical-correction.ts`|81|
|`src/initial-reminder-batch.ts`|61|
|`src/ml-coordinator.ts`|78, 127|
|`src/push-devices.ts`|60|
|`src/reminder-service.ts`|103, 216|
|`src/reminder-worker.ts`|196, 238|
|`src/session-http.ts`|288|
|`src/timed-appointment-mutation.ts`|172|
|`src/timed-appointment-service.ts`|150|
