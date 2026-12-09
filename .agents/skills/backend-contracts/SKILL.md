---
name: backend-contracts
description: Desarrollo backend estricto y modular con contratos Markdown, Zod y transacciones verificables.
---
# backend-contracts

Consulta `docs/vigente/01-DOMINIO-Y-DATOS.md`, `02-SEGURIDAD-Y-PRIVACIDAD.md` y contratos de `docs/backend/` aplicables. Implementa solo endpoints y esquemas autorizados; valida entradas en backend con Zod estricto, proyecta respuestas uniformes, usa repositorios parametrizados/Prisma en transacciones atómicas con outbox y autorización por propietario y actor. Nunca aceptes roles ni tenant desde el payload; toda modificación de cita existente por asistente requiere aprobación del propietario original. Actualiza el contrato Markdown en la misma tarea lógica. Durante la fase actual de programación no escribas ni ejecutes pruebas; conserva las existentes y registra las necesarias para la validación posterior.
