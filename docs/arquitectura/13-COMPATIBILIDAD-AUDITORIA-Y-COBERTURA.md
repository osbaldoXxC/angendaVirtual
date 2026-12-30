# Compatibilidad, auditoría y cobertura — v1.36

> Consulta v2.0: `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.


| Decisión | Estado |
|---|---|
| Inglés de interfaz | en-US confirmado |
| Auditoría | Cada 15 días y ante vulnerabilidades críticas |
| Cobertura | V8 Vitest / Istanbul compatible Jest, agregación verificada |
| Android mínimo | Por auditoría Expo y seguridad |
| iOS mínimo | Pendiente |
| Navegadores | Chrome, Edge, Firefox y Safari estables vigentes |

## Locale
- Interfaz web/móvil: es-MX predeterminado y modificable, inglés de Estados Unidos en-US confirmado; i18next/react-i18next, preferencia por dispositivo. Usar recursos y formatos explícitos, no detección automática que sustituya es-MX ni traducción automática de datos. Mantener lunes, AM/PM y zona horaria; probar ambos locales y conservar instantes y autorizaciones. NLU, STT y TTS inicialmente en español; inglés del asistente es fase posterior. Persistencia segura, resolución de idioma en correo/push y namespaces siguen pendientes.

## Dependencias
- Auditar dependencias cada 15 días y ante vulnerabilidades críticas detectadas, sin esperar al siguiente ciclo. Alcance: directas/transitivas, lockfiles, imágenes base, herramientas y componentes ML/Terraform según aplique. Registrar fecha, fuentes de avisos, alcance, versiones afectadas, exposición, severidad, remediación propuesta y evidencias de regresión; no confundir auditoría con actualización automática. Mantener versiones estables exactas, lockfiles y revisión previa. Definir responsable, fecha de inicio, fuentes de monitoreo, SLA de remediación y excepciones pendientes; bloquear aprobación si riesgo crítico sin resolver según gates vigentes. Sin instalación, push, publicación ni despliegue sin autorización.

## Cobertura
- Instrumentación confirmada: V8 para Vitest (web/backend) y cobertura compatible Istanbul para Jest Expo (móvil). Agregación verificada de líneas, funciones, ramas y sentencias con correspondencia de archivos fuente, sourcemaps, identificadores de ramas/funciones, rutas canónicas y denominadores únicos; no sumar reportes ni promediar porcentajes. Código compartido se cuenta una vez; verificar compatibilidad con fixtures de cobertura conocida, incluyendo solapamiento de ejecución y archivos sin cobertura. Si los mapas no son compatibles, bloquear gate y presentar solución autorizable, no inventar conversiones ni cambiar proveedor unilateralmente. Proveedor de exportación/formato concreto, agregador, exclusiones justificadas y configuración CI pendientes. Cada métrica global JS/TS mínimo 80%, más todos los escenarios críticos obligatorios. No confundir cobertura JS/TS con métricas ML o E2E; CI exclusivamente pruebas.

## Compatibilidad
- Android mínimo a determinar mediante auditoría de Expo y seguridad: revisar SDK Expo/React Native exactos candidatos, minSdk/targetSdk, dependencias nativas, soporte de parches, almacenamiento cifrado, biometría, micrófono, notificaciones y dispositivos físicos; documentar matriz y justificar versión antes de aprobarla. No fijar Android ni iOS por inferencia; iOS mínimo sigue expresamente pendiente. Versiones de tiendas, SDK, dispositivos objetivo y política de soporte posterior pendientes. Web: Chrome, Edge, Firefox y Safari en sus versiones estables vigentes al validar cada release. Registrar versiones exactas y SO probado; no asumir que Chromium de Playwright equivale a todos los navegadores ni WebKit equivale a Safari real. Probar navegadores reales cuando corresponda, documentar limitaciones y bloquear declaración de compatibilidad si faltan evidencias críticas. Revalidar ante cambios de navegador/dependencias; duración de soporte de versiones anteriores pendiente. Mantener seguridad/privacidad, responsive y accesibilidad en matriz.

## Evidencia requerida
- Registro de versiones y fechas, manifiestos/lockfiles, resultados por plataforma, matriz de escenarios críticos y reporte de agregación reproducible.
- Pruebas diseñadas AP747–AP770, no ejecutadas. No se instalan frameworks, no se ejecuta auditoría real, entrenamiento ni despliegue. Consultar P91–P94 y demás pendientes.

## Actualización v1.37 — decisiones vigentes
- Accesibilidad: WCAG 2.2 AA obligatoria para web, accesibilidad nativa móvil obligatoria en Android/iOS (no equiparar una prueba web con conformidad nativa). Verificar teclado, foco visible/no oculto, navegación, objetivos táctiles, alternativa a arrastre, autenticación accesible, contraste, zoom/reflow, texto adaptable, semántica y errores de formularios, lectores de pantalla (incl. TalkBack/VoiceOver), reducción de movimiento y alternativas al audio. Validar en es-MX/en-US y claro/oscuro; no depender solo del color, voz o gestos; incluir calendario, confirmaciones, OTP, estado de cola, avisos offline y aprobaciones. Pruebas automáticas complementan, no sustituyen revisión manual y dispositivos reales. axe-core con Playwright para automatización web y pruebas manuales web/móvil confirmadas v1.38. No declarar conformidad por herramientas automáticas; configuración, matriz y evidencias concretas pendientes.
- Conectividad móvil: optimizar para 4G y Wi-Fi con tolerancia a desconexiones; medir latencia variable, pérdida, cambio de red y reconexión, bytes transferidos, tiempos y errores. Reutilizar revalidación ETag tras autorización, tamaño de respuesta y paginación controlada, cancelación y reintentos acotados/idempotentes de operaciones seguras; mantener refresh único coordinado y no repetir mutaciones automáticamente sin garantía de idempotencia. Mantener snapshot cifrado y cola offline móvil autorizados, vigencia 7 días/168 h y revalidación de permisos/versiones antes de sincronizar; web sin persistencia privada, NLU/STT exclusivamente online, mostrar indisponibilidad y permitir agenda manual. No ampliar alcance offline, ni inventar objetivos 3G, perfiles exactos, timeout o backoff. Mostrar estados de conexión, cola y error accesibles/localizados; no presentar datos obsoletos como validados ni confirmar acciones que no se aplicaron.

## Actualización v1.38 — decisiones vigentes
- Accesibilidad v1.38: usar axe-core integrado con Playwright para pruebas automatizadas web, más pruebas manuales web y móvil obligatorias. Versiones exactas sujetas a auditoría y lockfile. Probar vistas, formularios, errores, foco/teclado, calendario, OTP, estados de cola (espera, vencimiento, cancelación, saturación), confirmaciones, temas e idiomas es-MX/en-US. axe-core no reemplaza WCAG 2.2 AA manual ni certifica accesibilidad nativa. Android/iOS: pruebas manuales en dispositivos físicos con TalkBack/VoiceOver, navegación, tamaño de texto/controles, avisos y alternativas a voz/gestos; Maestro complementa sin sustituirlas. Reportar resultados, criterios no automatizables y defectos; no declarar conformidad sin evidencia; matriz concreta, tags/reglas, combinaciones, responsables y procedimiento de revisión pendientes.
