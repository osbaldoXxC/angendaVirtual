---
name: aws-safe-deploy
description: Planifica AWS y contenedores con presupuesto acotado, mínimo privilegio y aprobación explícita.
---
# aws-safe-deploy

Consulta `docs/vigente/05-AWS-Y-OPERACION.md` y ficha activa (`I01`–`I03`). Usa Docker skill externa solo si se requiere y está auditada. Presupuesto máximo AWS <= 18 USD/mes (impuestos y pruebas incluidos) en `us-east-1`, instancia ARM64 candidata, S3/CloudFront OAC, HTTPS, IAM mínimo privilegio, secretos fuera de Git, backups 30 días, RPO <= 1 h / RTO <= 8 h objetivos y bloqueo de escrituras si RPO no verificable. CI solo pruebas; prohibido `terraform apply`, destroy, compras, DNS o deploy sin autorización explícita.
