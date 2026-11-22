# Catálogo de skills y procedencia

> Consulta v2.0: `docs/vigente/INDICE.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Las skills externas solicitadas están seleccionadas para el proyecto; se verificaron sus repositorios públicos. No se descargaron ni ejecutaron scripts upstream en este paquete. Instalación real requiere verificar revisión, licencia, contenido, scripts y compatibilidad del agente; consultar PRECONFIGURACION. Las skills locales del ZIP son originales, no copias de terceros.

| Skill externa | Fuente oficial | Uso |
|---|---|---|
| impeccable | https://github.com/pbakaus/impeccable/blob/main/plugin/skills/impeccable/SKILL.md | UX, jerarquía, auditoría visual, simplificar |
| React Best Practices | https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices | React web, render, waterfall y bundles |
| expo-native-ui | https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-native-ui/SKILL.md | pantallas nativas Expo |
| Vercel React Native Skills | https://github.com/vercel-labs/agent-skills/tree/main/skills/react-native-skills | listas, navegación, rendimiento móvil |
| security-threat-model | https://github.com/openai/skills/tree/main/skills/.curated/security-threat-model | amenaza basada en repo, activar con petición explícita |
| Docker Skills | https://github.com/docker/skills | seleccionar skill específica de catálogo para contenedores |

React no implica migración a Next/Vercel; Expo UI no autoriza instalar librerías fuera de contrato; Impeccable no reemplaza aprobación visual; Docker no autoriza ejecutar operaciones destructivas. Consultar referencias oficiales aplicables, no copiar instrucciones completas al prompt.

## Inventario histórico a auditar
scope-guard, feature-audit, harness-caching, security-audit, codeql-security-analysis, code-quality, frontend-design, frontend-ui-engineering, accessibility-inclusive-design, performance-optimization, async-processing-patterns, aws-deployment, playwright-e2e-testing, docker-compose-patterns. Son nombres documentados en conversaciones previas, no prueba de instalación actual ni de procedencia. En auditoría comprobar ruta, SKILL.md, hash, origen, versión, duplicados, compatibilidad y descubrimiento. Si no existe, no inventar ni instalar una homónima sin autorización. Preferir una skill por responsabilidad; locales abajo cubren reglas obligatorias aunque no existan externas.

## Propias incluidas
Ver `.agents/skills/` y `config/skills-manifest.json`. scope-guard, feature-audit, git-flow-atomic, context-efficiency, security-first, backend-contracts, cache-revalidation, ui-intuitive, mobile-secure, ml-reproducibility, voice-dialogue, aws-safe-deploy, verification-gates, skill-supply-chain. No son afirmaciones sobre herramientas externas; son procedimientos de proyecto.


### Decisiones de organización v1.53 (confirmadas)
- Repositorio privado **existente**, sujeto a auditoría. Nombre, organización, URL o ruta y autorización de acceso siguen pendientes. No crear repositorio, no asumir que está vacío o que existe `develop`. Para A01 basta acceso de lectura autorizado; sin identidad del repo, A01 documental puede avanzar pero su auditoría real queda bloqueada.
- Integración en `develop` por tarea verificada mediante merge expresamente autorizado; promoción de entregables verificados a `main` mediante autorización independiente. Las features parten de un SHA limpio y verificado de `develop` que incluya dependencias integradas. Si falta `develop`, hay divergencia o dependencia aún no integrada, detener el paso y pedir decisión/autorización; no crearla, fusionarla ni basarla en otra feature de forma implícita. Fast-forward de ramas locales solo si seguro y autorizado, sin modificar historial ajeno. Sin commits directos en `main` ni `develop`, ni push, PR, merge, rebase, tag, release o despliegue sin autorización específica. Mantener límite de 200 líneas (altas+bajas staged) y no fragmentar cambios artificialmente. Integración no autoriza publicación ni producción.
- Designar dos revisores humanos independientes antes de iniciar ML02; no se han designado. Doble revisión del 100% del piloto de 500 y corpus inicial de 5,000; consenso documentado. No sustituir revisores por IA, no usar datos privados, no generar piloto ni entrenar en esta entrega. No bloquea agenda manual.
- Plan maestro canónico de ejecución: `docs/gobierno/PLAN-MAESTRO.md`; antecedentes y requisitos de dominio conservados. Todas las tareas están por ejecutar. Las fichas son documentación, no issues creadas ni autorizaciones. Los pendientes siguen en `docs/gobierno/PREGUNTAS.md`; solo bloquear tareas afectadas. No inventar decisiones ni ejecutar comandos de cambio por leer una ficha.
