<p align="center">
  <img src="apps/web/public/agenda-virtual.webp" width="300" alt="Agenda Virtual">
</p>

# Agenda Virtual

Organiza citas, coordina cambios con tu equipo y consulta tu agenda en español. **Ari** convierte una petición escrita o hablada en una consulta o una propuesta que puedes revisar antes de guardar.

[Guía con capturas](docs/guia/README.md) · [Desarrollo local](#desarrollo-local) · [Arquitectura AWS](#arquitectura-aws) · [API web](docs/backend/WEB-API.md) · [Pruebas](#pruebas)

![Agenda semanal con el calendario de diciembre y citas de ejemplo distribuidas por día y hora](docs/guia/capturas/agenda.png)

> **Estado del proyecto** · Desarrollo y pruebas con datos ficticios. El repositorio incluye aplicaciones web y móvil, una API y modelos locales. La infraestructura de AWS se evalúa en un entorno de prueba. La integración de código en `main` y el despliegue son operaciones independientes.

## Recorrido por la aplicación

| [Nueva cita](docs/guia/README.md#crear-una-cita) | [Ari](docs/guia/README.md#hablar-con-ari) |
| --- | --- |
| [![Editor de una cita privada con fecha, horario, motivo y lugar](docs/guia/capturas/cita.png)](docs/guia/capturas/cita.png) | [![Propuesta de taller pendiente de confirmación en el chat de Ari](docs/guia/capturas/ari.png)](docs/guia/capturas/ari.png) |
| Elige una hora, solo la fecha o el día completo. Revisa la visibilidad y la zona horaria. | Revisa lo que entendió Ari. Puedes confirmar, corregir el mensaje o descartar la propuesta. |

| [Equipo](docs/guia/README.md#coordinar-cambios) | [Avisos](docs/guia/README.md#consultar-avisos) |
| --- | --- |
| [![Solicitudes recibidas con remitente, estado y vencimiento](docs/guia/capturas/equipo.png)](docs/guia/capturas/equipo.png) | [![Buzón de notificaciones con filtros de lectura](docs/guia/capturas/avisos.png)](docs/guia/capturas/avisos.png) |
| Vincula colaboradores y revisa sus solicitudes antes de aceptar un cambio. | Consulta notificaciones y recordatorios desde un mismo lugar. |

Las imágenes muestran la web ejecutada en Microsoft Edge con respuestas de API simuladas. [Ver el recorrido completo, desde el acceso hasta la llamada](docs/guia/README.md).

## Cómo funciona Ari

Por ejemplo, escribe o di «Agenda un taller de diseño para mañana a las diez de la mañana en la Sala Norte». Si faltan datos, Ari puede pedir una aclaración. Antes de confirmar, verifica la fecha exacta, la hora y la agenda de destino.

1. **Entrada.** El dictado permite editar la transcripción. En una llamada, el navegador mantiene el micrófono abierto mientras la sesión está activa. La detección de voz y las pausas delimitan cada turno.
2. **Interpretación.** El servidor transcribe con Vosk y procesa el texto con AgendaNLU. La cola admite una ejecución de inferencia activa a la vez. El audio se procesa en memoria acotada.
3. **Respuesta.** La web puede leer la respuesta con una voz local. Si vuelves a hablar, Ari interrumpe la salida y descarta resultados atrasados. La configuración de tiempos y umbrales está en [la máquina de estados](apps/web/src/ari-call.ts).
4. **Confirmación.** La API comprueba sesión, permisos y revisión vigente. Una propuesta del modelo por sí sola nunca autoriza una escritura.

[Contrato de Ari](docs/backend/WEB-ARI.md) · [Voz, privacidad y contexto](docs/vigente/04-ML-VOZ-Y-CONTEXTO.md) · [Cola de inferencia](docs/arquitectura/15-COLA-NLU-STT-Y-GATES.md)

## Arquitectura AWS

El diagrama representa la **topología de referencia para `us-east-1`**. El [ejemplo de Terraform](infra/terraform/agenda/private/) usa una cuenta ficticia, dominios `.invalid` y una distribución deshabilitada. Sirve para validar el diseño sin conectarse a una cuenta real.

```mermaid
flowchart TB
    web["Navegador"] -->|HTTPS| edge["CloudFront · TLS con ACM"]
    mobile["App móvil"] -->|HTTPS · API| edge
    edge -->|Web estática · OAC| site[("S3 privado · web")]
    edge -->|"/api* · sin caché"| origin["Origen privado de CloudFront"]
    subgraph vpc["VPC · subred privada"]
        subgraph host["EC2 ARM64 · instancia única"]
            api["API Node.js · Express"]
            db[("PostgreSQL")]
            queue["Redis · admisión de trabajos"]
            ml["Vosk y AgendaNLU"]
            jobs["Procesos de notificación"]
            api -->|Prisma| db
            api --> queue --> ml
            api --> jobs
            jobs --> db
        end
        db --> disk[("EBS cifrado · datos")]
        endpoint["Endpoint de S3"]
        db -.->|Respaldo y WAL| endpoint
        api -.->|Lectura de artefactos| endpoint
    end
    origin -->|HTTPS| api
    endpoint --> backup[("S3 privado · respaldos")]
    endpoint --> artifacts[("S3 privado · artefactos")]
```

| Decisión | Alcance y límites |
| --- | --- |
| Web y API | CloudFront accede al sitio privado con Origin Access Control. Las solicitudes de API tienen un origen propio y no deben recibir HTML de la aplicación ni respuestas privadas desde caché. [Distribución](infra/terraform/agenda/private/delivery.tf) |
| Cómputo y datos | PostgreSQL es la fuente de verdad. PostgreSQL y Redis permanecen internos. La referencia evalúa una `t4g.small` y dos volúmenes de 10 GiB para sistema y datos. Una sola instancia implica riesgo de interrupción. [Red y cómputo](infra/terraform/agenda/private/network.tf) |
| Recuperación | Se prevén respaldos diarios con retención de 30 días y archivo de WAL para recuperación puntual. Los objetivos son perder como máximo una hora de datos y recuperar la agenda manual en ocho horas. Falta demostrarlos en producción. Si la protección no se puede verificar, se bloquean las escrituras ordinarias. [Decisión de recuperación](docs/decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md) |
| Capacidad y costo | Escenario inicial de hasta 10 usuarios. El techo de **18 USD al mes** incluye impuestos y pruebas. Hay que verificar capacidad, tarifas y consumos antes de contratar. [Modelo de costos](infra/terraform/agenda/continuity/selected.tf) |

Consulta [AWS y operación](docs/vigente/05-AWS-Y-OPERACION.md), [el presupuesto](docs/operacion/PRESUPUESTO-Y-GATES.md) y [el ensayo local de entrega y retorno](docs/operacion/ENTREGA-I03.md). GitHub Actions ejecuta verificaciones. La entrega de infraestructura y aplicaciones requiere autorización separada.

## Desarrollo local

### 1. Preparar el repositorio

Usa Git, Node.js 24 LTS y pnpm. La [configuración del proyecto](package.json) fija pnpm 11.25.0 y requiere Node.js desde 24.22.3 y anterior a 25. Para reproducir el entorno de CI usa Node.js 24.22.3.

```sh
git clone https://github.com/osbaldoXxC/angendaVirtual.git
cd angendaVirtual
pnpm install --frozen-lockfile
pnpm --filter @agenda-virtual/backend exec prisma generate
```

### 2. Ver la web

```sh
pnpm --filter @agenda-virtual/web dev
```

Abre la URL que imprime Vite. Sin API configurada puedes ver el acceso. Las peticiones a `/api` devolverán 503 y necesitas un backend conectado para iniciar sesión.

### 3. Conectar la API

Prepara una base PostgreSQL de desarrollo con datos ficticios. Sigue el [procedimiento de arranque](docs/operacion/ARRANQUE-LOCAL.md) para configurar HTTPS, admisión, claves independientes y los servicios requeridos. Generar el cliente Prisma no aplica las migraciones. Revisa [el esquema y las migraciones](apps/backend/prisma/) antes de preparar la base.

| Componente | Configuración |
| --- | --- |
| API | `DATABASE_URL`, `AGENDA_CHANNEL`, `AGENDA_HTTPS_ORIGIN`, `AGENDA_HTTPS_PORT` y los archivos TLS y parámetros del procedimiento de arranque. |
| Vite | `AGENDA_DEV_API_ORIGIN` debe indicar el origen HTTPS exacto de la API. `AGENDA_DEV_TLS_KEY` y `AGENDA_DEV_TLS_CERT` apuntan a archivos locales. El origen del navegador debe coincidir con el autorizado por la API. |
| Ari opcional | La web usa `VITE_AGENDA_NLU_TEXT=1` y `VITE_AGENDA_NLU_VOICE=1`. El [servidor](apps/backend/src/server.ts) requiere `AGENDA_NLU_TEXT_LOCAL=1`, Redis, Python y los modelos correspondientes. La voz requiere `AGENDA_STT_MODEL_PATH` y permiso de micrófono. |

Con el entorno listo, ejecuta la API en una terminal y Vite en otra. Reinicia Vite si cambias las variables de entorno.

```sh
pnpm --filter @agenda-virtual/backend dev
```

Mantén claves, certificados privados, archivos de entorno y datos personales fuera de Git. Las variables `VITE_*` son visibles en el cliente. [Seguridad y privacidad](docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md).

### 4. Abrir el cliente móvil

```sh
pnpm --filter @agenda-virtual/mobile start
```

El paquete usa Expo y React Native. Revisa [las condiciones de conexión, caché y funcionamiento sin red](docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md) antes de probarlo. Un teléfono físico necesita una ruta autorizada a la API. Su `127.0.0.1` apunta al propio dispositivo.

## Pruebas

| Comando | Qué comprueba |
| --- | --- |
| `pnpm verify` | Tipos, lint, Vitest y pruebas de Node. Las de navegador usan `playwright-core` con Microsoft Edge instalado. |
| `pnpm format:check` | Formato del código y de los archivos cubiertos por Prettier. |
| `pnpm --filter @agenda-virtual/web build` | Compilación para distribución de la web. |
| `pnpm test:integration` | Integraciones del backend. Requiere una base de prueba desechable y el entorno de pruebas configurado. |
| `pnpm test:coverage:all` | Campaña de cobertura agregada. Revisa los servicios y pasos previos del [flujo de CI](.github/workflows/verify.yml). |

## Mapa del repositorio

| Ruta | Contenido |
| --- | --- |
| [apps/web](apps/web/) | Interfaz React, Vite y llamadas de Ari. |
| [apps/mobile](apps/mobile/) | Cliente Expo, almacenamiento seguro y sincronización. |
| [apps/backend](apps/backend/) | API Express, autorización, Prisma y coordinación de la inferencia. |
| [packages/agenda_nlu](packages/agenda_nlu/) | Interpretación en español, datos de entrenamiento y pruebas en Python. |
| [packages/shared](packages/shared/) | Código compartido por los clientes y servicios. |
| [infra/terraform/agenda](infra/terraform/agenda/) | Diseño privado, continuidad y herramientas de ensayo local. |
| [docs](docs/vigente/INDICE.md) | Decisiones vigentes, [plan maestro](docs/gobierno/PLAN-MAESTRO.md), [pendientes](docs/gobierno/PENDIENTES-POR-GATE.md) e [inventario](INVENTARIO.md). |

Para contribuir, consulta [las reglas del repositorio](AGENTS.md) y [el flujo de integración](docs/gobierno/GIT-FLOW.md). El trabajo se integra en `develop` antes de promoverlo a `main`.
