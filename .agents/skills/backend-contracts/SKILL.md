---
name: backend-contracts
description: Desarrollo backend estricto y modular con contratos Markdown, Zod y transacciones verificables.
---
# backend-contracts

Consulta `docs/vigente/01-DOMINIO-Y-DATOS.md`, `02-SEGURIDAD-Y-PRIVACIDAD.md` y contratos de `docs/backend/` aplicables. Implementa solo endpoints y esquemas autorizados; valida entradas en backend con Zod estricto, proyecta respuestas uniformes, usa repositorios parametrizados/Prisma en transacciones atómicas con outbox y autorización por propietario y actor. Nunca aceptes roles ni tenant desde el payload; toda modificación de cita existente por asistente requiere aprobación del propietario original. Actualiza contrato Markdown y pruebas en la misma tarea lógica.
