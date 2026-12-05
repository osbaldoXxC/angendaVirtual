---
name: mobile-secure
description: Construye Expo móvil con sesión segura, offline cifrado y UX nativa verificable.
---
# mobile-secure

Consulta `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md`, `02-SEGURIDAD-Y-PRIVACIDAD.md` y ficha activa. Refresh en `SecureStore`, access en RAM, sin `AsyncStorage` privado. Offline cifrado exclusivo móvil hasta 168 h desde validación servidor (rango últimos 30/próximos 90 días), bloqueo inmediato en segundo plano y purga obligatoria al vencer o cerrar sesión; sin extensión por desbloqueo ni resolución automática de conflictos. Carga skills externas Expo/RN solo si auditadas cuando la tarea las necesite; valida en dispositivos físicos biometría, micrófono, push y lifecycle.
