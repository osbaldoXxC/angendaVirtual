# W01 — inventario y preparación de auditoría

Base examinada: `41bdb7ab554820c1d3f4d39a03f024c8deb264f3`; rama local `codex/w01-web`; Node `v24.22.3`; Windows. Este inventario no es una auditoría de seguridad ni aprobación de versiones.

## Estado comprobado

- `apps/web/package.json` contiene únicamente nombre, versión y carácter privado; no declara dependencias ni scripts. No hay fuentes de interfaz bajo `apps/web`.
- No existe `node_modules` en la raíz de esta copia de trabajo. No se instalaron paquetes ni se consultó un registro de paquetes.
- A04 figura PARTIAL: el contrato de registro disponible no concede sesión al verificar; cookies, CSRF y contratos HTTP adicionales siguen pendientes. A05 figura BACKLOG en esta base. No se presupone que exista una API de agenda o sesión web completa.
- El contrato de navegación exige auditoría previa de versiones y autorización antes de instalar; la tarea de desarrollo está autorizada, pero no se autorizó instalar dependencias. Los tokens índigo documentados son valores de referencia, no pares de contraste certificados. La arquitectura prohíbe implementar rutas, formularios o traducciones por la sola actualización documental; su implementación requiere completar las condiciones técnicas previas.

## Auditorías pendientes

| Elemento | Evidencia necesaria antes de adoptar | Estado |
|---|---|---|
| React / Vite / Node | Versiones concretas compatibles, licencias, dependencias, mantenimiento, vulnerabilidades y build reproducible | NO EJECUTADO |
| Tailwind / shadcn/ui | Versiones, licencias, árbol, seguridad, tamaño y revisión de accesibilidad por componente incorporado | NO EJECUTADO (AP1060) |
| React Router | ADR de versiones compatibles, rutas anidadas, recarga, enlaces directos, guards, foco, errores, integración Query y tamaño del build | NO EJECUTADO (AP1062) |
| i18next / react-i18next | Versiones compatibles, recursos locales completos, fallback es-MX, pruebas en es-MX/en-US y persistencia de preferencia aún por decidir | NO EJECUTADO |
| React Hook Form / Zod / Axios | Compatibilidad, contratos y versiones auditadas; validación del servidor y credenciales limitadas al origen API permitido | NO EJECUTADO |
| Navegadores | Chrome, Edge, Firefox y Safari estables reales: registrar versión, SO, teclado, foco, reflow, ambos idiomas y temas | NO EJECUTADO |

No se ha elegido ninguna versión candidata ni se certifica compatibilidad, accesibilidad o ausencia de vulnerabilidades. La auditoría debe repetirse si cambian versiones, contratos o dependencias relevantes.

## Casos y dependencias

| AP | Aplicación a W01 y evidencia requerida | Estado |
|---|---|---|
| AP180–AP181 | Tema automático/manual, cambios del sistema y contraste/teclado | NO EJECUTADO |
| AP1059–AP1060, AP1062–AP1064 | Dirección visual, auditorías web/router y contraste de tokens | NO EJECUTADO |
| AP1066–AP1074 | Layout, rutas, contexto, calendario y formulario; requiere implementación y contratos vigentes | NO EJECUTADO |
| AP1077, AP1079, AP1082 | Estados, pruebas automáticas y manuales, evidencia y pendientes | NO EJECUTADO |
| AP291–AP295 | Campos de creación TIMED; depende de contrato A05 y validación servidor | NO EJECUTADO |
| AP182–AP184, AP1061, AP1080 | Voz o UI móvil: fuera de este bloque documental web; evaluar en sus consumidores | NO EJECUTADO |

Los demás casos asignados a W01 requieren mapeo individual antes de implementar cada flujo. Los guards no reemplazan la autorización backend y ningún estado de UI acredita una sesión o una operación confirmada.

## Siguiente bloque

Completar auditoría de librerías y matriz de navegadores, con versiones y evidencia reproducible; resolver la autorización de instalación cuando corresponda. Integrar después contratos A04 de sesión/CSRF y A05 de agenda efectivamente disponibles, sin anticipar endpoints o formatos. Implementar y verificar interfaz, pruebas de interacción/accesibilidad y cobertura del alcance. G01–G08 permanecen pendientes o parciales; no se ejecutaron lint, typecheck, cobertura ni pruebas de navegador en este bloque documental.
