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

## Funciones pendientes de presentación en la agenda web

- Citas cargadas y consulta manual por identificador.
- Búsqueda de citas por texto o fechas.
- Disponibilidad.
- Papelera.
- Panel de citas sin hora, de día completo y series.

La agenda oculta estos accesos mientras se revisa su ubicación. Los componentes y sus operaciones siguen disponibles para pruebas. La creación de citas y la apertura de su detalle desde el calendario siguen visibles, incluidas las citas sin hora y de día completo.

La verificación de esta presentación semanal usa la rama `feature/w01-agenda-compacta` sobre `56b8e6b` en Windows. `node --test apps/web/tests/compact-agenda.test.cjs` pasó en Edge 158. Comprobó siete días, alineación de la cita con su hora, paneles pendientes ocultos, acceso al detalle y los tres tipos existentes de creación. La comprobación HTTPS con PostgreSQL desechable confirmó la vista de escritorio y la cuadrícula desplazable en móvil a 390 px. Evidencia parcial para AP1066 y AP1067, limitada a Edge y datos ficticios.

## DECISIÓN HUMANA PENDIENTE

Referencia de la firma del propietario: `6421f5e` de `develop`. Las marcas **APROBADO** se limitan al alcance escrito. Las casillas diferidas no están firmadas como aprobación. Ninguna firma acredita ejecución de un gate de I02 ni autoriza AWS apply, facturación, promoción o entrega.

### T-013 · G08 web y G11 externo

- [x] **T013-01 · APROBADO (mover a I02).** Trasladar a T-030/I02 la revisión manual pendiente en Microsoft Edge con lector de pantalla y zoom. T-014 puede utilizar la evidencia local de W01 por excepción expresa. La excepción se limita a T-013 y conserva T-011 y T-012 como dependencias de integración. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T013-02 · APROBADO (mover a I02).** Trasladar a T-030/I02 la demostración de recuperación externa y reconciliación de datos y permisos. La evidencia con firmas sintéticas sigue siendo local. Firmado por osbaldoXxC, 2026-12-17.

[Registro de la firma en el PR #104](https://github.com/osbaldoXxC/angendaVirtual/pull/104).

### T-015 · G08 físico Android e iOS

- [x] **T015-01 · APROBADO (mover a I02).** Trasladar la validación en Android físico a T-030/I02. El ensayo existente en emulador Android 14/API 34 con datos ficticios es suficiente para el criterio de sesión y cambios de estado del cierre local de T-015. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T015-02 · APROBADO (mover a I02).** Trasladar compilación y validación nativa iOS en iPhone a T-030/I02. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T015-03 · APROBADO (mover a I02).** Definir y verificar el mínimo de iOS en T-030/I02. La versión mínima queda pendiente. Firmado por osbaldoXxC, 2026-12-17.

El [PR #83](https://github.com/osbaldoXxC/angendaVirtual/pull/83) y la [evidencia del emulador](../operacion/t015-dispositivos.md) documentan el alcance local. AP696, AP765 y AP1166 físicos quedan pendientes en I02.

### T-024 · ML06.04 y evaluación congelada

- [ ] **ML06-01 · Aprobar los umbrales ML06.04.** Evaluar en I02 la propuesta final versionada de T-024a, su SHA, método, valores por operación y riesgo, huella de validación, métricas y revisión selectiva AP1218/P163. Diferido a I02 por propietario 2026-12-17.
- [ ] **ML06-02 · Habilitar la evaluación congelada.** Resolver en I02 después de ML06-01 con candidato y particiones identificados. Test y holdout permanecen cerrados. Diferido a I02 por propietario 2026-12-17.

T-024 sigue BLOCKED. No se aprueban umbrales ni se activa ningún modelo.

### T-024a · Entrega de la propuesta de calibración

- [x] **APROBADO · Alcance de entrega.** Entregar la propuesta versionada como documentación sin aprobación previa de sus umbrales. Evaluar la propuesta en I02 mediante ML06-01. Firmado por osbaldoXxC, 2026-12-17.

T-024a sigue BLOCKED hasta que cierre T-023. Después corresponde recalcular solo en validación y registrar método, métricas por riesgo, huella y SHA.

### T-024b · Evaluación por riesgo y reserva cerrada

- [x] **APROBADO · Evaluación en validación.** Evaluar solo en la partición de validación. Mantener test y holdout cerrados. Queda prohibido ajustar umbrales con esas particiones. Firmado por osbaldoXxC, 2026-12-17.

T-024b sigue BLOCKED por T-023 y la propuesta versionada de T-024a. ML06-01 y ML06-02 siguen diferidos a I02.

### T-029 · Staging AWS y G10–G12

- [x] **T029-01 · APROBADO (mover a I02).** El cierre de I01 se evalúa con Terraform reproducible y evidencia local, incluido el contrato local de recuperación. I02 recibe esa evidencia como entrada. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T029-02 · APROBADO (mover a I02).** Trasladar la validación de ingreso TLS y entrega privada a T-030/I02. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T029-03 · APROBADO (mover a I02).** Trasladar la prueba de carga representativa en ARM64 y su evaluación G10 a T-030/I02. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T029-04 · APROBADO (mover a I02).** Trasladar la conmutación, recuperación operativa y reconciliación G11 a T-030/I02. Se conservan RPO ≤ 1 h y RTO ≤ 8 h. Firmado por osbaldoXxC, 2026-12-17.
- [x] **T029-05 · APROBADO (mover a I02).** Trasladar la comprobación G12 del costo total a T-030/I02. Se conserva el límite de 18 USD/mes, incluidos impuestos y pruebas. Firmado por osbaldoXxC, 2026-12-17.

[Registro de la firma en el PR #101](https://github.com/osbaldoXxC/angendaVirtual/pull/101). Se traslada la validación. Quedan pendientes las autorizaciones de operación y de gasto.

### T-031 · G13 y entrega manual

- [x] **T031-01 · APROBADO (designación parcial).** Administrador técnico: osbaldoXxC. Suplente pendiente de designación. Firmado por osbaldoXxC, 2026-12-17.
- [ ] **T031-02 · Promoción a `main`.** Diferido a I02 por propietario 2026-12-17.
- [ ] **T031-03 · Publicación de artefactos.** Diferido a I02 por propietario 2026-12-17.
- [ ] **T031-04 · Despliegue manual.** Diferido a I02 por propietario 2026-12-17.
- [ ] **T031-05 · Restauración u otra intervención.** Diferido a I02 por propietario 2026-12-17.

T-031 sigue BLOCKED por T-030/I02. La designación parcial no autoriza operaciones.
