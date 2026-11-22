---
name: aws-safe-deploy
description: Planifica AWS y contenedores con permisos mínimos y aprobación.
---
# aws-safe-deploy

Lee AWS-ENTORNOS y CI. Usa Docker skill específica si verificada. OAC, TLS, API sin caché, SG, IAM, secretos, backup/restore. Calcula costos con región aprobada. No aprovisionar, publicar ni destruir sin permiso. Prueba staging y rollback; no prometer HA.

## Aplicación v2.0
Consulta desde raíz `docs/vigente/05-AWS-Y-OPERACION.md` y ficha activa. Usar gates G10–G13; validar presupuesto incl impuestos/pruebas, ARM, protección RPO, detector y rollback; no apply, restore, destroy, marketing HA ni deploy sin autorización. Evaluar herramientas y costo, no contratar.

Resultado: evidencia concreta, riesgos, preguntas pendientes y estado. No ampliar alcance ni autoaprobar. El índice vigente y decisiones explícitas posteriores prevalecen sobre ejemplos históricos; copia íntegra de esta skill v1.53 en `docs/historico/Agenda_Virtual_Proyecto_v1.53.zip` (no instalar ni cargar automáticamente).
