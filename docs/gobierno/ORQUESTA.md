# Orquestación de tareas

1. Toma un ticket autorizado de `TASKS.md` tras revisar el plan maestro, sus dependencias, criterios y archivos permitidos. Asígnalo a un único agente y marca `IN_PROGRESS`; coordina los archivos compartidos antes de iniciar trabajos paralelos.
2. Verifica que `develop` exista y esté limpia, sin divergencias y con dependencias integradas. Crea una rama y un worktree exclusivos para el ticket, desde esa base verificada; por ejemplo, en PowerShell:

   ```powershell
   git worktree add -b feature/<id>-<descripcion> 'C:\Users\Baldo\.codex\worktrees\<id>\angenda vitual' develop
   ```

   Sustituye los marcadores por valores reales y vincula el checkout a la conversación mediante la herramienta de adjuntos disponible. No hagas fetch, actualización remota ni integración sin la autorización correspondiente.
3. Trabaja únicamente en los archivos permitidos. Antes de entregar, revisa `git status --short`, `git diff --stat`, `git diff --check` y `git diff`; incluye archivos nuevos en la revisión. Ejecuta `pnpm verify` y registra comandos, resultado y limitaciones. El PR del módulo debe incluir objetivo, archivos, verificaciones, riesgos y seguimientos; crear PR y fusionar requieren autorización.
4. Si aparece un archivo fuera de alcance, una dependencia, una decisión pendiente o un fallo que no puedes corregir, detén la parte afectada y marca el ticket `BLOCKED`. Informa causa, evidencia, archivos implicados y siguiente decisión necesaria; conserva los cambios y no alteres pruebas para ocultar el fallo.

## Gate de push

Antes de cada push, `.githooks/pre-push` ejecuta `pnpm verify` y bloquea el envío si falla. Corrige la causa antes de reintentar. Los agentes tienen prohibido usar `--no-verify`.

Con los scripts habilitados, `pnpm install` ejecuta `prepare` y activa el hook. Comprueba que `git config --get core.hooksPath` devuelva `.githooks`. Si falta, ejecuta `git config core.hooksPath .githooks` desde la raíz del repositorio.
