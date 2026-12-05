---
name: security-first
description: Aplica Zero Trust, anti-IDOR, prevención de filtraciones y revisión de credenciales.
---
# security-first

Consulta `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y `docs/backend/THREAT-MODEL-PRELIMINAR.md` según alcance. Aplica Zero Trust: autoriza por cuenta, propietario, vínculo, objeto y propósito antes de mutar o devolver 304; valida entradas con Zod en backend; protege CSRF/CORS, cookies `HttpOnly/Secure` en web, RAM/SecureStore en móvil y no uses almacenamiento local inseguro. Revisa logs, diffs, IAM y dependencias; usa solo datos ficticios en pruebas y verifica vulnerabilidades reales (altas/críticas bloquean publicación). Ante secreto expuesto, no lo reproduzcas: detener, revocar y escalar.
