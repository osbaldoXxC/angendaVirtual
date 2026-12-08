# Catálogo de skills y procedencia

> Consulta v2.0: `docs/vigente/INDICE.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Las skills externas solicitadas están seleccionadas para el proyecto; se verificaron sus repositorios públicos. No se descargaron ni ejecutaron scripts upstream en este paquete. No es obligatorio instalar todas las skills externas antes de iniciar tareas que no las necesiten: se auditan (revisión, licencia, contenido, scripts, colisiones y compatibilidad) únicamente cuando vayan a utilizarse; consultar PRECONFIGURACION. Las 14 skills locales son propias del proyecto, se conservan optimizadas y los subagentes cargan únicamente las relevantes a su subtarea.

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


### Reglas de organización vigentes (actualización v2.1 sobre v1.53)
- Repositorio privado existente y `develop` activos con avances parciales integrados; preservar cambios ajenos.
- Integración en `develop` por módulo funcional verificado mediante merge expresamente autorizado, con las excepciones parciales documentadas en Git Flow; promoción de entregables verificados a `main` mediante autorización independiente. Las features parten de un SHA limpio y verificado de `develop` que incluya dependencias integradas. Fast-forward de ramas locales solo si seguro y autorizado, sin modificar historial ajeno. Sin commits directos en `main` ni `develop`, ni push, PR, merge, rebase, tag, release o despliegue sin autorización específica. Política de commits: cambio lógico, coherente, verificable y revisable sin límite obligatorio de líneas (sustituye al límite histórico de 200 líneas). Integración no autoriza publicación ni producción.
- Revisores designados por el usuario para ML02: Ari y Alex. Antes de iniciar el piloto, comprobar identidad, disponibilidad y que puedan realizar revisiones humanas independientes. Doble revisión del 100% del piloto de 500 y corpus inicial de 5,000; consenso documentado. No sustituir revisores por IA, no usar datos privados, no generar piloto ni entrenar sin autorización. No bloquea agenda manual.
- Plan maestro canónico de ejecución: `docs/gobierno/PLAN-MAESTRO.md`; antecedentes y requisitos de dominio conservados. Las fichas son documentación operativa, no issues creadas ni autorizaciones automáticas; los pendientes siguen en `docs/gobierno/PREGUNTAS.md` sin bloquear trabajo independiente.
