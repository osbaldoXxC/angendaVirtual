# Idiomas, cobertura y dependencias — v1.35

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** H3 define es-MX predeterminado y en-US seleccionable por dispositivo. Aplicar L para dependencias del stack aprobado tras auditoría, versiones exactas y lockfiles. G05 exige cuatro indicadores separados en I02, con fuentes reales y sin doble conteo. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/03-CLIENTES-CACHE-Y-CALIDAD.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.


| Decisión | Estado |
|---|---|
| i18next + react-i18next | Confirmado web y móvil, es-MX/en-US |
| Idioma inicial | es-MX modificable |
| Preferencia | Independiente por dispositivo |
| NLU y voz | Español MVP; inglés fase posterior |
| Cobertura global JS/TS | 80% en cada una de cuatro métricas + todos los críticos |
| Versiones y lockfiles | Estables exactas tras auditoría; lockfile obligatorio |

## Internacionalización
- i18next y react-i18next confirmados para web y móvil. Español de México (es-MX) predeterminado y modificable; inglés disponible desde MVP de la interfaz. Preferencia de idioma independiente por dispositivo: cambiarlo en uno no altera otro ni la configuración de tema o zona horaria. Recursos locales versionados de ambos idiomas, sin traducción automática de contenido privado, IDs o códigos API. Locale inglés en-US confirmado v1.36; namespaces, formato de traducciones, mecanismo de persistencia seguro y gestión de plantillas de correo/push pendientes. No usar LocalStorage/sessionStorage ni persistencia privada web para recordar idioma; evaluar almacenamiento de preferencia no sensible compatible con política aprobada, sin introducir identificadores de sesión. No asumir sincronización de preferencias. Incluir estados de carga, errores, accesibilidad, pluralización, fallback es-MX y pruebas de textos faltantes; AM/PM y lunes permanecen. Validar cambios sin alterar datos, permisos ni instantes; recursos necesarios disponibles offline móvil.

## Asistente inteligente
- NLU, STT y TTS inicialmente en español; inglés del asistente inteligente se pospone a versión posterior, no es requisito funcional del MVP. En interfaz inglesa mostrar aviso localizado de que comandos de texto/voz funcionan en español; mantener toda agenda manual bilingüe. No ejecutar mutaciones si el comando no se comprende; no traducir instrucciones automáticamente ni enviar audio/texto a servicios externos. Si se usa el NLU desde interfaz inglesa, distinguir textos del sistema localizables de interpretación/transcripción y respuesta hablada en español. Motor STT/NLU EC2, TTS: evaluar Piper en español (v1.47), selección y ubicación pendientes; no ampliar dataset a inglés, entrenar ni desplegar sin autorización. Plan de expansión, fecha, detección de idioma y tratamiento de comandos mixtos pendientes; conservar confirmaciones, privacidad vocal y permisos.

## Gate de calidad
- Gate JS/TS: mínimo global 80% en cada métrica por separado: líneas, funciones, ramas y sentencias. Un promedio de métricas no sustituye los cuatro umbrales; usar numerador/denominador de elementos instrumentados por métrica, combinar reportes compatibles sin contar dos veces código compartido y documentar mapeo de fuentes, alcance, exclusiones justificadas y resultados por módulo. Código crítico no se excluye para elevar porcentajes; cualquier escenario crítico aplicable faltante, fallido, omitido o no ejecutado bloquea aprobación aunque los cuatro valores superen 80%. Definir configuración/agregador y evidencias antes de gate; no inventar resultados. E2E web/móvil y pruebas físicas siguen obligatorias según matriz; métricas ML/Python independientes. CI únicamente pruebas.

Ejemplo hipotético: líneas 90%, funciones 85%, ramas 79%, sentencias 92%: NO CUMPLE aunque el promedio sea superior al umbral. Si las cuatro alcanzan 80% pero falta un caso crítico, NO CUMPLE. No constituye evidencia ejecutada.

## Cadena de suministro
- Versiones estables exactas fijadas tras auditoría de compatibilidad, seguridad, licencia, mantenimiento y ARM64 donde aplique; no usar rangos ^/~, latest, versiones preliminares ni actualizaciones silenciosas en dependencias directas sin autorización. Lockfile obligatorio, versionado y coherente con manifiestos: pnpm-lock.yaml raíz para workspaces y CI instalación congelada; Python y Terraform bloqueados según sus mecanismos compatibles (herramienta y versiones exactas pendientes). Auditar transitivas, hashes/origen, scripts de instalación, vulnerabilidades y dependencias nativas; no editar lockfile para ocultar inconsistencias. Registrar versiones, justificación y cambios en evidencia; cambios mediante rama feature, auditoría, revisión y regresión. No fijar números de versión por inferencia; no instalar software en esta actualización. GHCR manual, imágenes por digest y política de retención vigente, sin CD.

## Límites
Solo planificación. No se modifica implementación, entorno, dependencias, repositorio remoto ni infraestructura. Consultar P87–P90 y restantes pendientes antes de resolver detalles que requieran decisión.

## Actualización v1.36 — decisiones vigentes
- Interfaz web/móvil: es-MX predeterminado y modificable, inglés de Estados Unidos en-US confirmado; i18next/react-i18next, preferencia por dispositivo. Usar recursos y formatos explícitos, no detección automática que sustituya es-MX ni traducción automática de datos. Mantener lunes, AM/PM y zona horaria; probar ambos locales y conservar instantes y autorizaciones. NLU, STT y TTS inicialmente en español; inglés del asistente es fase posterior. Persistencia segura, resolución de idioma en correo/push y namespaces siguen pendientes.
- Android mínimo a determinar mediante auditoría de Expo y seguridad: revisar SDK Expo/React Native exactos candidatos, minSdk/targetSdk, dependencias nativas, soporte de parches, almacenamiento cifrado, biometría, micrófono, notificaciones y dispositivos físicos; documentar matriz y justificar versión antes de aprobarla. No fijar Android ni iOS por inferencia; iOS mínimo sigue expresamente pendiente. Versiones de tiendas, SDK, dispositivos objetivo y política de soporte posterior pendientes. Web: Chrome, Edge, Firefox y Safari en sus versiones estables vigentes al validar cada release. Registrar versiones exactas y SO probado; no asumir que Chromium de Playwright equivale a todos los navegadores ni WebKit equivale a Safari real. Probar navegadores reales cuando corresponda, documentar limitaciones y bloquear declaración de compatibilidad si faltan evidencias críticas. Revalidar ante cambios de navegador/dependencias; duración de soporte de versiones anteriores pendiente. Mantener seguridad/privacidad, responsive y accesibilidad en matriz.
