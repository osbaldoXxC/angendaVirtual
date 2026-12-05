---
name: cache-revalidation
description: Implementa caché con revalidación backend obligatoria antes de mostrar datos o devolver 304.
---
# cache-revalidation

Consulta `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md`, `docs/backend/CACHE-ACEPTACION.md` y ficha activa. Mantén caché RAM aislada por sesión/actor/propietario/representación; revalida permisos y revisión en backend antes de 304 sin cuerpo, 200 actualizado o render. Comentarios modifican representación, no acuses. Limpia caché y cancela solicitudes al revocar, cerrar sesión o cambiar contexto. Redis es auxiliar sin autoridad; ante caída de Redis evalúa degradación por operación sin rebajar controles de seguridad ni usar caché CDN privada.
