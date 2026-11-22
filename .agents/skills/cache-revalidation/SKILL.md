---
name: cache-revalidation
description: Implementa caché con verificación backend antes de mostrar datos.
---
# cache-revalidation

Lee 04-CACHE y casos de aceptación. RAM por sesión/alcance, ETag, revisión SQL, 304 sin cuerpo, 200 actualiza, revocación limpia. Redis opcional sin autoridad, fallo consulta SQL, no caché CDN privada. Prueba concurrencia, logout, offline y mide bytes/latencia.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md` y ficha activa. Revalidar antes de 304 y render; separar claves por identidad/propietario/representación; comments cambian representación no acuses. Fallo Redis evalúa operación sin rebajar seguridad; no asegurar fallback SQL si no se verifican controles.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
