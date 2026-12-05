---
name: verification-gates
description: Exige pruebas verificables por cambio y gates G01–G13 por etapa sin falsificar cierres.
---
# verification-gates

Consulta `docs/vigente/INDICE.md`, `PLAN-MAESTRO.md` y ficha activa. Distingue tests obligatorios de cada cambio, gates de integración y gates de publicación. Aplica meta global JS/TS >= 80% en líneas, funciones, ramas y sentencias de forma progresiva por etapas (verificación del módulo/alcance durante desarrollo incremental y agregación V8/Istanbul verificada en `I02`), sin excluir código crítico ni falsificar cierres (`PARTIAL` si faltan fuentes). Altas/críticas reales bloquean publicación. Reporta comandos, SHA, entorno, AP y `PASS`/`FAIL`/`NO EJECUTADO`.

Para PostgreSQL ficticio en contenedor desechable: credenciales efímeras fuera de Git, puerto en `127.0.0.1`, esperar la inicialización definitiva tras `pg_isready` antes de probar y retirar únicamente el contenedor de ensayo.
