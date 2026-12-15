# Diseño candidato de cifrado offline móvil

T-003 documenta el diseño candidato y su plan de pruebas para S01. La decisión de habilitar almacenamiento offline sigue sujeta a los gates de [S01](../gobierno/tareas/S01.md), a la autorización de implementación y a las pruebas en dispositivos físicos. Se aplican [D18 y sus actualizaciones](09-OFFLINE-CIFRADO.md) y las [decisiones vigentes de seguridad y privacidad](../vigente/02-SEGURIDAD-Y-PRIVACIDAD.md).

## Alcance de los datos

Android e iOS podrán conservar una copia cifrada de las citas autorizadas que intersecten los últimos 30 días y los próximos 90 según la zona efectiva, con inicio inclusivo y fin exclusivo para intervalos. El snapshot excluye citas privadas ajenas. Los borradores autorizados irán en una cola cifrada y se mostrarán como pendientes y sin verificación en línea. PostgreSQL conserva el estado oficial y el backend revalida sesión, actor, propietario, vínculo, objeto y revisión antes de leer o aplicar cada operación sincronizada. Web conserva únicamente las vistas revalidadas en RAM. [Decisiones vigentes de clientes y caché](../vigente/03-CLIENTES-CACHE-Y-CALIDAD.md)

## Amenazas y límites

| Amenaza | Control propuesto y límite |
| --- | --- |
| Dispositivo perdido, copia del almacenamiento o restauración de un respaldo | Cifrar snapshot y cola, vincular la llave al dispositivo y excluir base, archivos auxiliares y material de claves de copia o transferencia. Comprobar qué restaura cada SO, incluida la reinstalación. |
| Lectura por otro actor, propietario o sesión | Usar una base y una llave independientes por instalación, cuenta y propietario. Validar el alcance y la sesión de la autorización local antes de abrir la base y antes de entregar datos. Bloquear y descartar resultados de operaciones iniciadas en un contexto anterior. |
| Sustitución de base, alteración de páginas o restauración de una generación vieja | Verificar integridad y el alcance guardado dentro de la base. Contrastar su generación con el registro protegido y negar acceso ante datos ambiguos. Una copia antigua mantiene su antigüedad aunque el contenido cifrado sea íntegro. |
| Revocación durante la desconexión o manipulación del reloj | Acotar la autorización a 168 h desde validación del servidor. La revocación remota solo puede conocerse al reconectar. Ante una señal temporal insuficiente, exigir validación en línea. |
| Exposición en memoria, registros o capturas del sistema | Ocultar la vista sensible y cerrar accesos al perder primer plano. Acotar la vida de llaves, datos descifrados y resultados pendientes. Excluir material privado de registros, telemetría y volcados. Un dispositivo o proceso comprometido conserva capacidad de observar datos mientras están abiertos. |

## Almacén y custodia de llaves

La base ya contiene adaptadores candidatos bajo [apps/mobile/src/offline](../../apps/mobile/src/offline). El adaptador SQLCipher y el almacén de claves constituyen el punto de partida. Confirmar `cipher_version`, abrir con una llave aleatoria de 256 bits generada mediante el CSPRNG del sistema, comprobar la llave y el alcance cifrado, y solo entonces leer o escribir snapshot y cola. El identificador de archivo es opaco y el acceso queda denegado si falla cualquiera de esas comprobaciones. La configuración del proyecto habilita SQLCipher. La validación del binario y de sus archivos WAL, temporales y respaldos se hace en builds nativas. [Expo SQLite para SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/)

Custodiar cada llave de base con SecureStore y requerir autenticación del dispositivo al obtenerla. Validar la protección efectiva mediante Android Keystore o Keychain de iOS y la combinación permitida de biometría y credencial del sistema. No usar PIN propio, una llave alternativa ni un prompt separado como sustituto de esa protección. Bloqueo, cancelación, pérdida de protección, cambio de credencial o llave inválida mantienen el alcance inaccesible hasta completar la recuperación autorizada. En iOS se evalúa la clase local al dispositivo del candidato y la política de código de desbloqueo. [Expo SecureStore para SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/) · [Android Keystore](https://developer.android.com/privacy-and-security/keystore) · [Protección del Keychain de Apple](https://support.apple.com/en-euro/guide/security/secb0694df1a/web)

El refresh móvil permanece en su almacén seguro independiente y el access token en RAM. La llave de citas se usa solo mientras el almacén la necesite. Cerrar las conexiones al bloquear y limpiar los buffers modificables, sin asumir borrado verificable de cadenas de JavaScript. Conservar solo metadatos opacos en el registro de generaciones y purgas. Un fallo de llave sobre una base existente requiere recuperación o purga, con revalidación del servidor antes de aprovisionar otra generación.

## Vigencia, rotación y purga

- **Vigencia.** Anclar la última validación de cada alcance a la respuesta autenticada del servidor con una muestra monotónica. Al llegar a 168 h, bloquear y purgar antes de cualquier lectura o sincronización. El desbloqueo y un intento fallido de sincronización dejan intacta la vigencia. Mostrar las advertencias de 48 h, 24 h y 1 h cuando el SO permita entregarlas. Los prototipos de reloj en proceso y con persistencia Android son candidatos. Ante reinicio, restauración o pérdida de continuidad, exigir validación en línea si el tiempo transcurrido no puede demostrarse. Al reconectar, comprobar la sesión y los permisos antes de presentar datos o enviar la cola.
- **Rotación planificada.** Propuesta para migración de formato o renovación explícita, sujeta a prototipo. Con alcance vigente y revalidado, bloquear escritores y sincronización, generar otra llave y copiar a una nueva base cifrada solo snapshot y pendientes todavía autorizados. Conservar revisiones, orden e idempotencia de pendientes. Verificar integridad y alcance bajo la llave nueva, publicar la generación activa mediante un registro duradero y retirar la llave antigua junto con todos sus archivos. La rotación no renueva el plazo offline.
- **Interrupción de rotación.** Una caída antes de publicar deja activa la generación previa solo si sigue autorizada y su integridad es verificable. Después de publicar, únicamente la nueva generación puede reabrirse y se debe completar el retiro de la anterior. Un estado de cambio ambiguo se bloquea hasta reconciliarlo. El prototipo debe probar exclusión entre procesos, escritura duradera y recuperación tras cierre abrupto.
- **Pérdida de confianza y purga.** Ante vencimiento, revocación conocida o logout confirmado, bloquear primero e invalidar las lecturas en curso. Registrar la purga pendiente de forma duradera, cerrar conexiones y retirar llaves, base, cola, WAL, archivos auxiliares y cachés del alcance afectado. En logout retirar además los tokens locales. Una purga interrumpida o fallida mantiene bloqueado el acceso durante el siguiente inicio hasta completar la limpieza. La recuperación de un alcance purgado empieza con un nuevo snapshot autorizado. Un logout local desconectado deja pendiente la reconciliación remota.

## Plan de pruebas

Usar fixtures sintéticos y registrar SHA, versión de app y SO, dispositivo, AP, comando o pasos y resultado. Estas pruebas específicas quedan **NO EJECUTADAS** en T-003.

| Grupo | Evidencia de aceptación |
| --- | --- |
| Cifrado e integridad (AP161–AP164, AP214) | Buscar datos ficticios en base, WAL, temporales, logs y copias. Impedir lectura con llave ausente o incorrecta, páginas manipuladas, base de otro alcance o generación restaurada. |
| Aislamiento y alcance (AP185–AP186, AP197, AP201–AP202) | Comparar dos cuentas y propietarios, snapshot mínimo, pérdida selectiva de permiso, cambio de sesión con lectura pendiente y ausencia de persistencia privada en web. |
| Vigencia y desbloqueo (AP187–AP192, AP212–AP213) | Probar justo antes del límite, en 168 h y después. Simular cambio de reloj, suspensión, reinicio, autenticación cancelada, cambio de biometría y reinstalación sin ampliar el plazo. |
| Sincronización (AP165–AP168, AP193–AP198, AP203–AP211) | Tras reconexión comprobar revalidación previa, idempotencia ante caída poscommit, conflictos con resolución manual y edición por asistente como solicitud al propietario. |
| Rotación, purga y ciclo de vida (AP161–AP164, AP212–AP214, AP1161–AP1166) | Interrumpir en cada fase de publicación o purga, probar contención de accesos simultáneos, retiro de la llave anterior, logout confirmado o cancelado, y la ausencia de contenido visible en segundo plano o al regresar sin desbloqueo. |

La aprobación de S01 requiere confirmar en dispositivos físicos Android e iOS la custodia con credencial segura, exclusión de backups, comportamiento del reloj y recuperación de rotación y purga. Hasta contar con esa evidencia, los adaptadores siguen siendo candidatos y el diseño no habilita datos reales.
