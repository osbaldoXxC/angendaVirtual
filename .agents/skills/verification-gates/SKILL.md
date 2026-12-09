---
name: verification-gates
description: Conserva los gates G01–G13 para la fase posterior de validación.
---
# verification-gates

Consulta `docs/vigente/INDICE.md`, `docs/gobierno/PLAN-MAESTRO.md` y la ficha del módulo. Durante la fase actual de programación, no escribas ni ejecutes pruebas, ni ejecutes lint, typecheck o compilación para verificar. Conserva las pruebas existentes y registra como pendientes las verificaciones y CI; no declares gates aprobados sin evidencia. Al comenzar la fase posterior de validación, aplica estos momentos:

- Validación posterior. Prioriza los controles dirigidos pendientes de autenticación, autorización, integridad, criptografía y migraciones. Reutiliza evidencia vigente cuando corresponda.
- Cierre del módulo. Consolida unitarias, integración de contratos y dependencias modificadas, seguridad, regresiones afectadas, criterios AP, cobertura de su alcance, lint, formato, typecheck y compilación aplicables. Ante fallos, repite los controles afectados. Confirma los checks obligatorios de CI sobre el commit final antes de fusionar.
- Integración y publicación. Ejecuta suites globales cuando lo exija un gate, un cambio de dependencias o CI. La meta global JS/TS es >= 80% individualmente en líneas, funciones, ramas y sentencias, con agregación V8/Istanbul en `I02` y antes de publicación. Incluye código crítico y registra `PARTIAL` si faltan fuentes. Las vulnerabilidades altas o críticas verificadas bloquean publicación.

Al cierre registra comandos, SHA, entorno, AP, limitaciones y resultado `PASS`, `FAIL` o `NO EJECUTADO`.

Para PostgreSQL ficticio en contenedor desechable: credenciales efímeras fuera de Git, puerto en `127.0.0.1`, esperar la inicialización definitiva tras `pg_isready` antes de probar y retirar únicamente el contenedor de ensayo.
