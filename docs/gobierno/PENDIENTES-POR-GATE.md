# Pendientes por gate · 2026-12-15

[Resolución y lista humana única](RATIFICACION-2026-12-15.md#intervenciones-humanas) · [Matriz con condiciones por ID](Matriz-P001-P164.csv) · [Entradas por etapa](PLAN-MAESTRO.md)

Solo detener la operación que carezca de su entrada o evidencia. Los 15 cortes de TASKS son elegibles tras la orden posterior y el reclamo requerido. La ratificación no ejecuta ninguna prueba.

|Puerta|Evidencia que aún falta|Alcance de la espera|
|---|---|---|
|G01 · alcance|Orden posterior, SHA de base, AP concretos, rutas, lease del ID y contratos. Para un corte usar insumos aislados según su ficha.|Inicio de esa unidad. El cierre previo íntegro es necesario para integrar.|
|G02 · arquitectura|Contratos de proveedor y consumidor, ADR aplicable, versiones compatibles, seguridad, licencias y lockfiles verificados bajo L. Revisar cada 15 días y ante críticas. Skills externas solo al necesitarlas y con permiso.|Instalación o cambio afectado. No pedir aprobación por parámetro ordinario.|
|G03–04 · implementación y pruebas|Verificación de tarea y pruebas reales del alcance. A03 y A04 locales cerrados en T-007/008. Quedan integración operativa, correcciones, restauración, retención y avisos.|Cierre del módulo. No extrapolar resultados de otro SHA.|
|G05 · cobertura|Reutilizar fixtures y medición V8 histórica. Agregar Jest/Istanbul real, mapas de fuentes, AP763 y ≥80 % en cada uno de los cuatro indicadores sin promediar.|Alcance en cada módulo. Agregación en I02 y publicación.|
|G06–07 · seguridad y privacidad|Prueba de aislamiento, revocación, borrado, cifrado, reloj y permisos. Resolver hallazgos altos o críticos reales. P149 y P152 siguen sin activación. Revisión legal y del riesgo del correo antes de datos reales.|Operación sensible y salida real. Datos ficticios permitidos en la fase futura.|
|G08 · clientes|Matriz Android/iOS, biometría, purga al vencer, reconexión, micrófono, Expo, TalkBack y VoiceOver físicos. Chrome, Edge, Firefox y Safari reales, axe y WCAG 2.2 AA.|Certificación aplicable. No frenar lógica aislada.|
|G09 · ML|T-019 aprobó catálogo y T-020 autorizó supervisión débil. Conservar particiones y cinco semillas de ML03/04. P163 exige AP1218 selectiva. T-024a preliminar sin temporal, revalidar con T-023. T-024b requiere además SHA de la propuesta. Mantener cerrados test y holdout hasta validar ML06.04.|Validación humana y selección final. Sin reabrir el piloto.|
|G09–10 · voz y cola|Comparativas Redis/Lua, exclusión global, equidad, límites por turno, Vosk y Piper, limpieza de audio, paridad y recursos ARM. Una conversación activa por sesión y 10 000 000 bytes/60 s ya decididos.|Integración correspondiente, sin activar motores por inferencia.|
|G10 · rendimiento|Prueba mixta representativa, red, k6, p95, errores, memoria, IOPS y CPU. Validar SLO y capacidad con el propietario.|Afirmaciones de rendimiento y SKU, sin fijar cifras sin medir.|
|G11 · recuperación|I01.04 entrega contrato aislado a [T-032](../decisiones/ADR-RPO-AUTORIDAD-ESCRITURA.md). Demostrar verificación, caducidad, revocación, transacciones y PITR. I02 exige reconciliación y recuperación segura, RPO ≤1 h y RTO ≤8 h.|Escrituras protegidas denegadas sin evidencia. Ensayo local y garantía operativa separados.|
|G12 · presupuesto|P155–160. Identificar cuatro dominios, medir costos reales, temporales e impuestos hasta 18 USD mensuales, verificar alertas y obtener autorización de gasto.|AWS real, no el diseño local de Terraform ni pruebas ficticias.|
|G13 · publicación|G2/G3 conservan la verificación del remoto y los permisos bajo Git Flow. G4 exige revisión independiente y CI sobre SHA final aunque las ramas carezcan de protección. Operadores, ventanas, rollback, aprobación de modelo, promoción y entrega independientes.|Solo la acción remota afectada. G4 nunca cubre main ni despliegue.|

Los ensayos técnicos no sustituyen la aprobación de criterios materiales. El índice AP permite localizar casos, sin declarar ejecución. Conservar el histórico y actualizar al integrar cada dependencia.
