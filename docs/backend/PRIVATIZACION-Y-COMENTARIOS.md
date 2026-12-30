# Privatización transaccional y comentarios — v1.10

> **[Ratificación del 2026-12-15](../gobierno/RATIFICACION-2026-12-15.md).** Al privatizar cancelar solicitudes pendientes y conservar historia para el dueño. Ningún vínculo nuevo hereda acceso restringido. Solo el autor con acceso vigente puede modificar o retirar lógicamente su comentario. La conservación se vincula a la cita salvo obligación justificada. Prevalece sobre cualquier antecedente incompatible de este archivo.

> Consulta v2.0: `docs/vigente/01-DOMINIO-Y-DATOS.md` y `docs/vigente/INDICE.md`. Este documento conserva detalles e historia por versión; las decisiones explícitas posteriores sustituyen únicamente puntos incompatibles. No aplicar propuestas o referencias antiguas como decisiones nuevas; consultar residual si hay choque.

Reglas confirmadas; estrategia técnica candidata.

## Compartida → privada
Solo propietario original. Vista previa autorizada muestra asignaciones que se retirarán y explica pérdida de acceso. Confirmación vinculada a actor, cita y revisión. Backend bloquea fila, comprueba propietario y versión, verifica confirmación y retira asignaciones activas, modifica visibilidad, aumenta revisiones, registra auditoría y actualiza representaciones/outbox dentro de la misma transacción. Si falla, rollback de todo. No modificar vínculos generales ni otras citas.

Los registros históricos de asignación, acuse y comentario permanecen protegidos. Las solicitudes anteriores no pueden aplicar después de perder acceso o versión; su estado terminal exacto y aviso son pendientes. Las notificaciones antiguas no autorizan acceso; envío y apertura revalidan. Los asistentes no leen, buscan, interpretan vía NLU ni modifican el recurso privatizado, incluso con IDs conocidos y ETag anterior. No mostrar datos privados en contadores/errores. Los datos ya vistos no pueden retirarse retroactivamente del conocimiento de una persona. Recompartir exige acción explícita; no reactivar asignaciones ni acceso histórico automáticamente (v1.50).

## Comentarios independientes
Crear directo con acceso vigente. Solo autor con acceso vigente edita o elimina lógicamente su comentario; autor y alcance inmutables. Historial de revisiones protegido, control de concurrencia e idempotencia según contrato. Validar texto y renderizar sin HTML activo. No cambiar campos de cita ni reiniciar acuses. Comentario eliminado fuera de lista activa. No purga, moderación ajena ni restauración de comentarios por inferencia; retención y acceso histórico pendientes.

## Responsables múltiples
Cada asignación pertenece a cita/propietario/actor autorizado. Acuse único por asignación, actor y revisión. No copiar estados entre responsables ni asumir realización global a partir de un solo responsable. Modificación efectiva exige nuevo acuse de cada responsable vigente aplicable. Privacidad retira asignaciones activas, preserva historial restringido; no exigir acuse de una cita a la que ya no se tiene acceso.

Pruebas AP46–AP47 y AP53–AP60. No implementar casos pendientes sin ADR.

## Aplicación v1.11
Privatización debe invalidar acceso y operaciones pendientes al reconectar; no prometer eliminación remota inmediata offline. Comentarios offline requieren política y revisión vigente al sincronizar.

## Actualización v1.50 — decisiones vigentes
v1.50 — decisiones aprobadas de dominio, datos y API. Referencia canónica: `docs/backend/CONSOLIDACION-DOMINIO-DATOS-API.md`. Las 15 reglas sustituyen menciones históricas incompatibles; los diseños físicos y contratos de wire siguen candidatos hasta revisión A01. No implementado.
- Privatización: Historial permanece accesible al propietario; recompartir no reactiva automáticamente acceso a comentarios e historial previamente restringidos. Acceso actual a cita compartida no implica acceso histórico. No borrar historial ni ampliar permisos; tratamiento de nueva concesión explícita y solicitudes históricas sujeto a política pendiente.

## Actualización v1.51 — seguridad y privacidad
v1.51 — políticas aprobadas de seguridad y privacidad. Referencia canónica: `docs/backend/CONSOLIDACION-SEGURIDAD-Y-PRIVACIDAD.md`. Sustituye referencias históricas incompatibles sobre estas 15 decisiones; detalles técnicos y jurídicos no resueltos permanecen pendientes. No implementado.
- Administrador técnico: Sin acceso ordinario al contenido de agendas, conversaciones ni expedientes. Gestión de infraestructura y métricas minimizadas no otorga rol de propietario ni acceso a contenido. No crear acceso excepcional implícito ni rol de lectura global; operador de recuperación limitado a evidencia de identidad. Revisar accesos de DB, backups, logs, soporte y herramientas.
- Retención de relaciones de cita: Conservar comentarios, solicitudes y acuses mientras exista la cita y aplicar purga asociada, salvo obligación de conservación justificada. Incluye fase de eliminación lógica 90 días y no modifica caducidad de solicitud 7 días ni auditoría 365 días. Separar conservación legal restringida de contenido operativo; definir evidencia, autoridad, alcance, plazo y eliminación final. No borrar evidencia de otros propietarios arbitrariamente.
