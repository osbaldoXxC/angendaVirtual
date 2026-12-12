# Agenda Virtual Inteligente — v2.1

Agenda colaborativa privada, web React/TypeScript/Vite y móvil Expo, operación offline móvil cifrada y asistente AgendaNLU propio en español. El repositorio privado ya está activo en `develop` con avances parciales integrados (ver `docs/gobierno/PLAN-MAESTRO.md`, fichas `A03.md`/`A04.md` y evidencias en `docs/operacion/`); no equivale a aplicación completa ni autorización productiva.

## Comenzar
1. Leer [AGENTS.md](AGENTS.md) (reglas vigentes v2.1: autorizaciones A/B/C, auditoría diferencial, commits lógicos y paralelismo) y [fuentes vigentes](docs/vigente/INDICE.md).
2. Revisar [plan maestro](docs/gobierno/PLAN-MAESTRO.md), [pendientes por gate](docs/gobierno/PENDIENTES-POR-GATE.md) y la ficha activa `docs/gobierno/tareas/<ID>.md`.
3. Verificar estado Git diferencial y trabajar en rama `feature/<id>-<descripcion>` desde `develop` limpia.

Para visualizar la interfaz web durante el desarrollo, instala las dependencias
del workspace y ejecuta `pnpm --filter @agenda-virtual/web dev`. Sin un backend
configurado, las rutas `/api` responden 503 y la pantalla permite ver el inicio
de sesión sin simular autenticación. Para conectar un backend real se requieren
`AGENDA_DEV_API_ORIGIN` con origen HTTPS exacto y `AGENDA_DEV_TLS_KEY` y
`AGENDA_DEV_TLS_CERT` con las rutas de la clave y certificado del servidor web
local; el backend debe autorizar el origen HTTPS que use el navegador. No incluyas
las claves ni certificados privados en el repositorio. La conexión no habilita
las escrituras que el control RPO mantiene bloqueadas.

27 fichas de trabajo, 142 subtareas, 8 fases, 13 gates y 1,228 casos de aceptación trazables. 14 skills propias optimizadas y 6 externas candidatas auditables bajo demanda. Integración `feature -> develop` y promoción `develop -> main` por entregable con autorizaciones separadas; commits lógicos, coherentes, verificables y revisables sin límite obligatorio de líneas (sustituye límite histórico de 200 líneas). AWS <= 18 USD/mes incluyendo impuestos y pruebas.

El archivo histórico v1.53 queda en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` sin cargarlo por defecto. El registro de decisiones y preguntas conserva historia; consultar fecha/precedencia. Ver [inventario](INVENTARIO.md).
