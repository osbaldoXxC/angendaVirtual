---
name: verification-gates
description: Exige pruebas reales y evidencia de aceptación.
---
# verification-gates

Lee calidad, pruebas y ficha. Unit/integration/E2E/ML según riesgo y alcance. No saltar o relajar para verde. Reporta comandos, PASS/FAIL/NO EJECUTADO y artefactos redactados; parcial si falta gate. Distingue propuesta y medición; sin publicación automática.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/INDICE.md` y ficha activa. Gates G01–G13, AP por ficha y evidencia exacta; global 80% cada métrica con agregación verificada, altos/críticos bloquean, no inventar PASS, medir seguridad, accesibilidad, ML, costo y recuperación según aplicabilidad.

Para PostgreSQL ficticio en contenedor nuevo, usa una base desechable dedicada, credenciales efímeras fuera de Git y puerto limitado a localhost. En la inicialización de la imagen oficial, `pg_isready` puede responder durante el servidor temporal que luego se reinicia: espera también el fin de inicialización y confirma disponibilidad del servidor final antes de probar. Retira únicamente el contenedor creado para el ensayo; registra fallos y reintentos sin secretos.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
