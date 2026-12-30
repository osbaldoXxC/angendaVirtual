---
name: verification-gates
description: Consolida la verificación al cierre del módulo y aplica los gates G01–G13 por etapa.
---
# verification-gates

Consulta `docs/vigente/INDICE.md`, `docs/gobierno/PLAN-MAESTRO.md` y la ficha del módulo. Aplica tres momentos:

- Implementación continua. Ejecuta controles dirigidos cuando desbloqueen trabajo o detecten un fallo crítico inmediato. En autenticación, autorización, integridad, criptografía y migraciones, conserva la verificación mínima que evite propagar un defecto. Reutiliza evidencia vigente.
- Cierre del módulo. Consolida unitarias, integración de contratos y dependencias modificadas, seguridad, regresiones afectadas, criterios AP, cobertura de su alcance, lint, formato, typecheck y compilación aplicables. Ante fallos, repite los controles afectados. Confirma los checks obligatorios de CI sobre el commit final antes de fusionar.
- Integración y publicación. Ejecuta suites globales cuando lo exija un gate, un cambio de dependencias o CI. La meta global JS/TS es >= 80% individualmente en líneas, funciones, ramas y sentencias, con agregación V8/Istanbul en `I02` y antes de publicación. Incluye código crítico y registra `PARTIAL` si faltan fuentes. Las vulnerabilidades altas o críticas verificadas bloquean publicación.

Al cierre registra comandos, SHA, entorno, AP, limitaciones y resultado `PASS`, `FAIL` o `NO EJECUTADO`.

Para PostgreSQL ficticio en contenedor desechable: credenciales efímeras fuera de Git, puerto en `127.0.0.1`, esperar la inicialización definitiva tras `pg_isready` antes de probar y retirar únicamente el contenedor de ensayo.
