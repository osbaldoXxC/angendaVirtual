# Orquestación de tareas

1. **Sincroniza.** Con autorización para fetch, ejecuta `git fetch origin --prune`, verifica la base y lee `TASKS.md` en `origin/develop`. Si corresponde actualizar la rama local, hazlo solo por fast-forward desde un checkout limpio de `develop`. Detén el paso si la base falta o diverge.
2. **Elige.** Toma el primer ticket autorizado en `TODO` con dependencias `DONE`, ficha y archivos permitidos definidos. Consulta `git ls-remote --heads origin "refs/heads/lease/<ID>"` y comprueba los leases de los contratos requeridos. Omite los candidatos ocupados. Si falla la consulta, resuelve el error antes de interpretar la salida.
3. **Reclama.** Usa el SHA verificado de `origin/develop` y el nombre fijo del lease. Aplica las autorizaciones y el gate de push vigentes.

   ```powershell
   git push --porcelain --force-with-lease="refs/heads/lease/<ID>:" origin <develop-sha>:refs/heads/lease/<ID>
   ```

   Sustituye los marcadores por los valores reales. La expectativa vacía solo permite crear una referencia ausente. Exige código 0 y una línea con `*` y `[new branch]` para la referencia exacta. Si ambas máquinas envían el mismo SHA, la segunda puede obtener `=` (`[up to date]`) con código 0. Eso no concede propiedad. Si Git indica que la ref existe, ejecuta `git fetch origin --prune` y vuelve a elegir. Si el resultado es ambiguo, no trabajes en el ticket y reporta el lease para revisión. Tras adquirirlo, vuelve a sincronizar y confirma que el ticket sigue elegible antes de empezar.
4. **Reserva los contratos requeridos.** Usa el mismo comando y la misma comprobación, sustituyendo la referencia por `refs/heads/lease/contract-<nombre>`. Adquiérelos en orden alfabético y antes de editar. Los nombres fijos son `contract-schema-prisma` para `apps/backend/prisma/schema.prisma`, `contract-migrations` para `apps/backend/prisma/migrations/**`, `contract-application-http` para `apps/backend/src/application-http.ts` y `contract-packages-types` para los tipos exportados en `packages/**`. Si otro ticket ocupa un contrato requerido, reporta `BLOCKED` con el contrato implicado y conserva los leases ya adquiridos. Las autorizaciones particulares de cada contrato siguen vigentes.
5. **Crea el worktree.** Tras confirmar los leases, crea la rama `feature/<ID>-<desc>` desde la base sincronizada y verificada.

   ```powershell
   git worktree add -b feature/<ID>-<desc> 'C:\Users\Baldo\.codex\worktrees\<ID>\angenda vitual' origin/develop
   ```

   Vincula el checkout a la conversación, registra `IN_PROGRESS` y deja constancia del reclamo en la rama con el ID, la máquina y la fecha UTC real. Con el gate y la autorización aplicables, publica la rama con `git push -u origin feature/<ID>-<desc>`.
6. **Trabaja y entrega.** Edita solo los archivos permitidos. Revisa `git status --short`, `git diff --stat`, `git diff --check` y `git diff`, incluidos los archivos nuevos. Ejecuta `pnpm verify` y registra comandos, resultados y limitaciones. Si aparece un bloqueo fuera del alcance, detén la parte afectada, documenta causa y evidencia, y conserva los leases. Con las autorizaciones vigentes, publica los commits, abre el PR del módulo a `develop` y espera CI y revisión sobre el commit final. El PR incluye objetivo, archivos, verificaciones, riesgos y seguimientos.
7. **Cierra.** Con CI y revisión aprobadas y autorización de fusión, integra el PR. Deja `TASKS.md` en `DONE` mediante un commit separado incluido en el PR, tras comprobar que CI y revisión cubren el commit final, o mediante un PR de cierre autorizado después de la fusión. Confirma que `DONE` ya figura en `origin/develop` antes de liberar los leases. Con autorización de borrado, elimina la rama de trabajo en remoto y local, y elimina las referencias de lease del ticket y de sus contratos. Por ejemplo, `git push origin --delete refs/heads/lease/<ID>`. Ejecuta `git fetch origin --prune` y comprueba la limpieza. Si la actualización o la limpieza se interrumpe, conserva los leases pendientes y reporta el estado.
8. **Repite.** Vuelve al paso 1 hasta que no queden tickets `TODO` elegibles y libres. Reporta los ejecutados, los `BLOCKED`, los omitidos y los posibles leases huérfanos. Un lease sin rama asociada o sin PR abierto se reporta como posible huérfano. El operador verifica si sigue en uso antes de autorizar su borrado. No se libera por tiempo transcurrido.

## Gate de push

`pnpm verify` requiere Microsoft Edge instalado en cada máquina. La prueba `apps/web/tests/nlu-conversation.test.cjs` usa `playwright-core` con `channel: 'msedge'`. Si Edge no está disponible, la prueba falla y el hook bloquea el push. Restablece el acceso a Edge antes de reintentar. No instales Chromium sin un ticket dedicado y autorización explícita.

Antes de cada push, `.githooks/pre-push` ejecuta `pnpm verify` y bloquea el envío si falla. Corrige la causa antes de reintentar. Los agentes tienen prohibido usar `--no-verify`.

Con los scripts habilitados, `pnpm install` ejecuta `prepare` y activa el hook. Comprueba que `git config --get core.hooksPath` devuelva `.githooks`. Si falta, ejecuta `git config core.hooksPath .githooks` desde la raíz del repositorio.
