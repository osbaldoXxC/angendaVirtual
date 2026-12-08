# A05 · Operaciones internas de agenda manual

Implementación parcial en la rama local A05, sobre develop 41bdb7a. La autorización de A05 permite definir la representación técnica de estos casos del [dominio vigente](../vigente/01-DOMINIO-Y-DATOS.md).

- El servicio interno `createManualAgendaService` obtiene la identidad del token y opera con un identificador de agenda UUID. Cada transacción comprueba la sesión y la pertenencia a la agenda. Un vínculo laboral vigente habilita la consulta de citas compartidas y la creación de citas compartidas. La agenda propia permite ambos niveles de visibilidad y no necesita vínculo.
- El alta exige selección explícita de visibilidad, título, motivo, lugar, fecha civil y una zona reconocida por PostgreSQL. Aplica prioridad normal y modalidad presencial por omisión, con dirección requerida para esta última. Admite modalidades base presencial, virtual y telefónica, y `CUSTOM` con `customModalityId` activo de la misma agenda.
- La representación técnica actual de persona y expediente en una cita son `personName` y `caseReference`: campos de texto libres, opcionales y anulables, almacenados en la propia cita. En altas, omitirlos o enviar `null` los deja sin valor. En `PATCH`, omitirlos conserva el valor vigente y enviar `null` lo borra; cualquier valor no nulo debe contener texto no vacío al recortar espacios y no puede incluir NUL. No se crea ni presupone una entidad/contacto de persona o expediente, una relación con otro registro o un adjunto/documento. Estos valores pueden contener información sensible: no deben registrarse en logs.
- El catálogo personalizado mantiene hasta 10 entradas por tipo y agenda, con nombres duplicados rechazados tras normalización de mayúsculas y diacríticos. Solo el propietario puede crear categorías; para crear modalidades se permite propietario o asistente con vínculo vigente. Las categorías requieren color aceptado por la política proporcionada al servicio; si no se configura política, la creación se rechaza. Las entradas se asocian a la agenda y no pueden referenciarse desde otra.
- Una cita puede tener cero o hasta 10 categorías distintas de su propio catálogo. El alta acepta `categoryIds`; el propietario puede reemplazarlas en una operación separada con revisión vigente. Los asistentes no pueden modificar categorías de citas existentes. La modificación incrementa revisión y guarda las categorías previas en el snapshot de la cita; crear o reemplazar categorías participa en la auditoría transaccional.
- El retiro/restauración de entradas de catálogo es lógico y revisado: no borra la entrada, sus asociaciones existentes ni su historial; incrementa revisión y registra el cambio. El listado normal muestra solo entradas activas; `includeRetired=true` permite al propietario inspeccionar también las retiradas. Restaurar falla si el nombre ya está activo o si se alcanzaría el máximo de 10 entradas activas del tipo. Un nombre de categoría retirado puede usarse para crear otra entrada; restaurar la anterior falla por duplicado mientras exista esa entrada activa. Los nombres de modalidades retiradas permanecen reservados para creación y renombrado. Categorías solo las puede retirar/restaurar el propietario; modalidades permiten propietario o asistente con vínculo vigente.
- Retirar una categoría o modalidad se bloquea si sigue asociada a una cita no cancelada ni eliminada que el servicio considera activa o futura. Para `TIMED` con `endsAt` posterior al reloj actual se bloquea el retiro. Si falta `endsAt`, no existe un estado de finalización para determinar si sigue en curso; el control actual bloquea el retiro hasta contar con evidencia y no le asigna duración. Para `DATE_ONLY` y `ALL_DAY`, si falta `civilEndExclusive` se usa el día posterior a `civilDate` como fin exclusivo en la zona de la cita. Las entradas retiradas no se pueden asignar a una cita nueva ni seleccionar para cambiar a esa modalidad/categoría; asociaciones existentes permanecen. Una edición de otro campo puede conservar la misma referencia de modalidad retirada que ya tenía la cita.
- La cita almacena `modality: CUSTOM`, la identidad estable `customModalityId` y una copia `customModalityName`; la FK compuesta restringe referencia al mismo calendario y a una entrada `MODALITY`, y `customModalityKind` concreta ese tipo. Mientras la entrada está activa, lecturas de la cita muestran el nombre vigente del catálogo; retirarla hace que las lecturas usen el nombre guardado en la cita. Los snapshots de revisiones previas mantienen el nombre que tenían y no se reescriben al renombrar el catálogo. El renombre no modifica en lote las citas ni incrementa sus revisiones.
- `CUSTOM` requiere `customModalityId`; modalidades base no deben llevarlo. La entrada debe pertenecer al calendario y estar activa para una asignación nueva. El propietario puede crear/editar la cita; un asistente con vínculo vigente puede crearla si es compartida, pero no editar una cita existente. `customModality` en búsqueda filtra por UUID exacto; `text` no incluye el nombre de modalidad. No hay modelo ni expansión de recurrencias, por lo que el bloqueo de retiro solo inspecciona filas de eventos existentes y no detecta ocurrencias futuras no materializadas.
- Migraciones presentes en el diff: `20261208000400_custom_modality_enum` añade `CUSTOM` al enum; `20261208000500_custom_modality_event` añade ID/tipo/nombre de modalidad personalizada, CHECK de forma, FK compuesta e índice. Estas migraciones y las pruebas dirigidas actuales de modalidad personalizada esperan verificación independiente; no se declaran PASS por su mera presencia en el árbol.
- Una cita con horario recibe fecha civil, inicio con offset explícito y fin opcional. PostgreSQL valida que los valores locales y el offset correspondan a la zona elegida. Las citas sin hora y de día completo se almacenan como fechas civiles y admiten un fin civil exclusivo. El día completo se considera ocupado salvo elección explícita.
- `availability(accessToken, calendarId, query)` exige `start` y `end` como instantes ISO con offset, y `end > start`; su ventana es `[start,end)`. Requiere sesión vigente y alcance de propietario o vínculo laboral activo, revalidado dentro de la transacción. Devuelve solo una página ordenada de pares `{ start, end }` ocupados, sin IDs ni contenido de citas. Incluye todos los eventos TIMED (también privados, pero solo como período) y ALL_DAY con `allDayBusy=true`; DATE_ONLY y ALL_DAY configurado disponible se excluyen. ALL_DAY se proyecta usando su zona IANA y fin civil exclusivo, con el día siguiente como fin predeterminado. Un TIMED sin fin devuelve `{ start, end: null }` cuando su inicio cae dentro de la ventana; no se inventa una duración. Sin duración máxima de ventana en el servicio.
- El alta bloquea la agenda y, cuando interviene un asistente, el vínculo vigente. Si hay un cruce, devuelve únicamente períodos ocupados y una confirmación opaca ligada a la sesión, la entrada validada, el vínculo y las revisiones de las citas afectadas. La segunda petición recalcula la advertencia dentro de la transacción antes de guardar. La llave de la confirmación y la comprobación de protección de escritura son dependencias del constructor. Cuando la protección no se puede verificar, la escritura queda bloqueada. El alta conserva actor y revisión del vínculo usados.
- La edición, cancelación, eliminación lógica y restauración requieren sesión del propietario original, agenda, ID de cita y revisión positiva vigente. El backend toma el bloqueo de la agenda, verifica el alcance de la cita y comprueba la protección de escritura y la sesión antes de mutar. Una revisión desactualizada devuelve `stale-revision`.
- La edición recibe una descripción completa y conserva una copia de la revisión anterior en el historial interno de la cita. La transición de compartida a privada por edición general devuelve `privatization-required` sin modificar cita, revisión ni auditoría. El flujo dedicado requiere vista previa y confirmación explícita: la vista previa muestra solo cantidades de asignaciones, solicitudes y recordatorios afectados; el comprobante opaco se liga a sesión, agenda, cita, revisión y huella de esos efectos. La confirmación revalida propietario original, sesión, revisión, protección de escritura y huella bajo bloqueo transaccional; revocación, snapshot, cambio a privada e historial/auditoría deben confirmarse juntos. Si los efectos cambiaron, devuelve conflicto sin mutar. La revocación depende de un adaptador transaccional de A06; sin él, el flujo falla cerrado y devuelve `write-unavailable` (HTTP 503). Por ello, esta implementación no afirma que la integración o invalidación de A06 esté completada. La confirmación de cruces distingue el alta, la edición y la restauración, y excluye la propia cita. Antes de devolver los períodos ocupados y la confirmación se comprueba nuevamente la sesión.
- El cierre `complete` solo lo autoriza al propietario, requiere revisión vigente y registra `completedAt`, `completedById`, incremento de revisión y auditoría `COMPLETED` de forma transaccional. Una repetición sobre cita ya realizada devuelve el estado existente sin incrementar de nuevo la revisión. Los estados cancelado o eliminado no se pueden cerrar. La regla de dominio limita el cierre manual a citas sin responsables; A05 aún no tiene modelo de responsables y por eso no puede verificar esa condición. La finalización por todos los responsables, su autorización y sus avisos corresponden a A06.
- `correctHistory` es una mutación individual del propietario sobre una cita ya realizada o pasada. Una cita `TIMED` con fin se considera pasada cuando `endsAt` es igual o anterior al instante actual; sin fin, al terminar su fecha civil en la zona de la cita. Para `DATE_ONLY` y `ALL_DAY`, se considera pasada al concluir el día o intervalo civil en la zona de la cita; si no hay fin exclusivo se usa el día siguiente a `civilDate`. No se infiere duración ni se marca realizada automáticamente. La corrección recibe la descripción completa, conserva `completedAt` y `completedById` si existían, no permite cambiar visibilidad, incrementa revisión, audita `HISTORICAL_CORRECTED` y guarda snapshot previo en la transacción. `categoryIds` omitido conserva asociaciones, `[]` las elimina y referencias nuevas deben ser categorías activas de la misma agenda. No reactiva ni encola recordatorios. Solo la ejecuta el propietario; los cambios de asistentes a citas existentes siguen sujetos al flujo de aprobación general. La regla de cierre manual aún requiere ausencia de responsables, condición que A05 no puede verificar sin el modelo de A06.
- La cancelación y la eliminación usan fechas independientes. La eliminación excluye la cita del listado, la búsqueda y la disponibilidad. La restauración solo puede ocurrir antes del límite de 90 días, conserva la cancelación previa y exige confirmar cruces si vuelve a ocupar horario. Esta operación modifica únicamente el estado de eliminación y la revisión de la cita.
- Cada escritura registra en la misma transacción una entrada `event_changes` con operación, revisión, actor, instante y procedencia laboral cuando corresponde. El fallo del registro revierte la escritura. La auditoría conserva metadatos mínimos separados del contenido privado. Las revisiones de contenido se almacenan en `event_revision_snapshots` con una clave foránea que obliga a considerar su eliminación al implementar la purga autorizada de citas.
- El historial visible permite al propietario consultar snapshots de cualquier cita de su agenda. Un asistente con vínculo vigente solo puede consultar revisiones de citas compartidas cuya concesión de historial esté registrada para ese vínculo y revisión; el registro se genera para revisiones compartidas durante el vínculo. No incluye revisiones previas al vínculo, posteriores a su revocación ni de otro vínculo, y una revinculación no amplía el período. Citas privadas y eliminadas no se muestran al asistente. La disponibilidad de revisiones anteriores a la instalación de la concesión queda cerrada por omisión; no se infiere acceso sin evidencia. Las revisiones conservan su contenido según la política de retención de la cita.
- La búsqueda interna aplica las mismas condiciones de sesión, vínculo y privacidad que el listado, comprobando autorización antes de filtrar y paginar. Normaliza mayúsculas, diacríticos y espacios y usa coincidencia literal para `text`, `title`, `reason`, `location`, `personName` y `caseReference`; `text` busca título, motivo, lugar, persona, referencia de expediente y nombre de categoría. `category` y `customModality` filtran por UUID; `date` y `priority` son filtros exactos. No busca por responsable ni nombre de modalidad en texto libre. Los campos de persona y expediente son los textos opcionales descritos arriba, no relaciones externas. La tolerancia ortográfica queda para una etapa posterior. No se deben registrar los valores de búsqueda de persona o expediente en logs.
- La disponibilidad del servicio pagina con `page` entero positivo predeterminado 1 y `pageSize` predeterminado 25, máximo 100; orden estable por inicio y UUID, sin conteo total. Query inválida, parámetro desconocido/repetido, rango no creciente o paginación inválida devuelve `invalid`; calendario fuera del alcance o vínculo revocado devuelve `not-found`. La proyección no expone detalles privados; fecha sin hora no crea bloque de disponibilidad.
- El catálogo, la asignación de categorías y el retiro/restauración lógica de entradas tienen implementación local en este worktree, con migración y pruebas dirigidas en el árbol. El cierre y la corrección histórica tienen operaciones locales, con los límites descritos arriba; no equivalen a completar la política de responsables y avisos de A06 ni a cerrar A05. La purga, la integración con asignaciones, solicitudes, histórico visible y avisos también siguen pendientes. No se afirma una verificación adicional más allá de la evidencia registrada abajo.
- Esta actualización documental no ejecutó ni verificó pruebas, cobertura, métricas o CI para los campos de persona y expediente; no añade resultados de verificación.


## Evidencia dirigida

Base `41bdb7ab554820c1d3f4d39a03f024c8deb264f3` con los cambios locales de este bloque. Windows, Node 24.22.3 y PostgreSQL 18.7 efímero con datos ficticios.

- `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` · PASS, 19 migraciones.
- `pnpm test:integration apps/backend/tests/manual-agenda.integration.test.ts` · PASS, 1 escenario de integración. Cubre alta con prioridad y modalidad predeterminadas, dirección requerida, offset incompatible, agenda ajena, cita privada fuera de la consulta laboral, alta laboral, conflicto confirmado, confirmación desactualizada, vínculo revocado y bloqueo de escritura por protección insuficiente. Evidencia parcial para AP243, AP244, AP245, AP247, AP291, AP311, AP322, AP363 y AP1088.
- ESLint y Prettier dirigidos en el servicio y su prueba · PASS. `git diff --check` · PASS. Campaña consolidada, cobertura y CI pendientes de cierre.

La comprobación dirigida ampliada en la misma base cubrió las 19 migraciones y la prueba de agenda manual. El caso usa una sesión que vence durante la espera de un bloqueo y comprueba que el servicio deniega la operación sin exponer períodos. También fuerza un fallo del registro de auditoría y comprueba que PostgreSQL revierte el alta. Comprueba búsqueda de compartidas, rechazo de mutación por otro actor, disposición de revisiones, edición auditada, cancelación independiente, eliminación lógica, restauración con confirmación de cruce y el límite de 90 días. Evidencia parcial para AP37–39, AP608–609, AP1095 y AP1098–1099. Typecheck, ESLint y Prettier dirigidos y `git diff --check` pasaron.

La comprobación final de este bloque volvió a aplicar las 19 migraciones en PostgreSQL sintético. La prueba dirigida confirmó que la edición general rechaza la privatización y conserva tanto la visibilidad como la revisión y la auditoría, que una sesión vencida durante el bloqueo recibe `unauthorized` con y sin cruce y con protección de escritura inactiva, incluso cuando presenta una confirmación desactualizada, y que el contenido anterior de una edición se guarda en el historial de la cita. ESLint, Prettier, TypeScript y la comprobación de diferencias pasaron.

## Verificación dirigida A05 — 7 de diciembre de 2026

Base `fb73766` más el diff local de categorías. Entorno: Windows, Node 24.22.3, pnpm 11.25 y PostgreSQL 18.7 sintético en loopback.

- `pnpm --filter @agenda-virtual/backend exec prisma migrate deploy` · PASS, 23 migraciones.
- `pnpm exec vitest run --config apps/backend/vitest.integration.config.mjs apps/backend/tests/manual-agenda.integration.test.ts apps/backend/tests/manual-agenda-http.integration.test.ts apps/backend/tests/agenda-catalog.integration.test.ts apps/backend/tests/agenda-identity-http.integration.test.ts apps/backend/tests/links.integration.test.ts apps/backend/tests/manual-agenda-purge.integration.test.ts` · PASS, 6 suites y 22/22 pruebas.
- `pnpm exec tsc --noEmit` · PASS. ESLint y Prettier dirigidos · PASS. `git diff --check` · PASS.
- Evidencia parcial del alcance A05; no equivale al cierre del módulo. Cobertura y CI no ejecutados. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — 7 de diciembre de 2026

Base `9fb29b1` más el diff local de retiro/restauración de catálogos. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 24 aplicadas.
- Seis suites de integración (`agenda-catalog`, `agenda-identity-http`, `manual-agenda`, `manual-agenda-http`, `manual-agenda-purge` y `links`) · PASS, 24/24 pruebas. El comando exacto no quedó registrado en la evidencia recibida.
- TypeScript, ESLint, Prettier dirigidos y `git diff --check` · PASS.
- Evidencia parcial de A05; cobertura y CI no ejecutados. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — 7 de diciembre de 2026

Base `98bd92a` más el diff local de modalidad `CUSTOM`. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 26 aplicadas.
- Seis suites de integración (`manual-agenda`, `manual-agenda-http`, `manual-agenda-purge`, `agenda-catalog`, `agenda-identity-http` y `links`) · PASS, 25/25 pruebas. No se registra el comando de ejecución.
- TypeScript, ESLint, Prettier compatibles y `git diff --check` · PASS.
- Evidencia parcial de A05. Cobertura y CI no ejecutados. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — persona y expediente — 7 de diciembre de 2026

Base `8ac3f32` más el diff local de persona/expediente. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 27 aplicadas.
- Seis suites de integración · PASS, 27/27 pruebas. No se registra el comando exacto.
- TypeScript, Prettier y `git diff --check` · PASS.
- ESLint dirigido falló inicialmente por dos variables no usadas; tras corregirlas, ESLint dirigido · PASS.
- Suite `manual-agenda` ejecutada posteriormente · PASS, 6/6 pruebas.
- Evidencia parcial de A05. Cobertura y CI NO EJECUTADOS. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — 7 de diciembre de 2026

Base `b4d6818` más el diff local de disponibilidad. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 26 aplicadas.
- Seis suites de integración (`manual-agenda`, `manual-agenda-http`, `manual-agenda-purge`, `agenda-catalog`, `agenda-identity-http` y `links`) · PASS, 26/26 pruebas. No se registra el comando de ejecución.
- TypeScript, ESLint, Prettier y `git diff --check` · PASS.
- Evidencia parcial de A05. Cobertura y CI no ejecutados. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — cierre y corrección histórica — 7 de diciembre de 2026

Base `869fc24` más el diff local de cierre/corrección. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 29 aplicadas.
- Seis suites de integración (`manual-agenda`, `manual-agenda-http`, `manual-agenda-purge`, `agenda-catalog`, `agenda-identity-http` y `links`) · PASS, 29/29 pruebas. No se registra el comando exacto.
- TypeScript, ESLint, Prettier dirigidos y `git diff --check` · PASS.
- Evidencia parcial de A05; cobertura y CI no ejecutados. No se asignan AP nuevos en este registro.

## Verificación dirigida A05 — privatización — 7 de diciembre de 2026

Base `47c1d04` más el diff de privatización. Entorno: Windows, Node 24.22.3 y PostgreSQL 18.7 sintético.

- Migraciones · PASS, 30 aplicadas.
- Seis suites de integración · PASS, 30/30 pruebas.
- TypeScript, ESLint, Prettier y `git diff --check` · PASS.
- Evidencia parcial: los efectos se ejercitaron mediante un adaptador sintético; no hubo integración real con A06. Cobertura y CI NO EJECUTADOS. No se asignan AP nuevos en este registro.
