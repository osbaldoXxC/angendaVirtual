---
name: security-first
description: Aplica Zero Trust, prevención de filtraciones y revisión de credenciales.
---
# security-first

Lee docs/arquitectura/03-SEGURIDAD.md y threat model. Autoriza por objeto antes de 304, valida entradas, CSRF, refresh, cookies/SecureStore, no almacenamiento local inseguro. Revisa logs, diffs, bundle, IAM y dependencias. Ante secreto expuesto no lo reproduzcas; detener, revocar y escalar. Tests de aislamiento, no confiar en ML.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/02-SEGURIDAD-Y-PRIVACIDAD.md` y ficha activa. Zero Trust, cada objeto/tenant y versión, credenciales/OTP por propósito, anti-IDOR/CSRF, datos ficticios, amenazas y casos negativos, ni vulnerabilidades altas/críticas reales en publicación. Revisar privacidad y riesgo residual del correo.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
