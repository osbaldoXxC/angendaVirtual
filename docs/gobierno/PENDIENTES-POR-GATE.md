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

## Registro para firma · Máquina A

Estado de referencia: `6421f5e` de `develop`. Las casillas están sin firmar. Una firma acepta únicamente el alcance escrito junto a esa casilla. Registrar titular, fecha, SHA o evidencia y los límites aplicables. Las decisiones propuestas no cambian estados de tickets, gates ni leases.

### T-013 · G08 web y G11 externo

**DECISIÓN HUMANA PENDIENTE.** Las casillas se firman en el [PR #104](https://github.com/osbaldoXxC/angendaVirtual/pull/104).

Propuesta: llevar la revisión manual pendiente de Edge a T-030/I02 y admitir la evidencia local de W01 como entrada para integrar T-014 solo mediante excepción expresa. La certificación WCAG 2.2 AA, la cobertura global de I02 y la recuperación externa siguen pendientes.

### T-015 · G08 físico Android e iOS

**DECISIÓN HUMANA PENDIENTE**

- [ ] **T015-01 · Android físico.** Habilitar un Android de prueba compatible con API 34/ARM64 y autorizar el laboratorio con cuentas ficticias. Propuesta: conservar Android 14/API 34 como mínimo aprobado y ejecutar bloqueo al ir a segundo plano, vista previa, reanudación, rotación/reinicio/cierre, credencial o biometría, almacenamiento protegido, parches y TalkBack.
- [ ] **T015-02 · iOS nativo.** Designar un iPhone y un equipo o runner con Xcode y autorizar una compilación e instalación de laboratorio. Propuesta: probar con datos ficticios SecureStore, biometría y código del dispositivo, cambio o cancelación de biometría, renovación, suspensión, vista previa, parches y VoiceOver.
- [ ] **T015-03 · Mínimo de iOS.** Aprobar la versión mínima de iOS y los equipos de la matriz propuesta. Propuesta: decidir con el informe de compatibilidad del SDK y la prueba en el iPhone de referencia antes de certificar M01.

Firmar al identificar dispositivos, versiones, responsable y entorno. El [corte #83](https://github.com/osbaldoXxC/angendaVirtual/pull/83) aporta evidencia en emulador solo para el alcance local de T-027. La aceptación física AP696/AP765/AP1166 exige resultados de los equipos designados.

### T-024 · ML06.04 y evaluación congelada

**DECISIÓN HUMANA PENDIENTE**

- [ ] **ML06-01 · Aprobar los umbrales ML06.04.** Firmar el SHA exacto de la propuesta versionada, los valores por operación y riesgo, el método de calibración y rechazo y sus límites. Propuesta: aprobar solo tras integrar T-023, recalibrar con la partición de validación de T-022, revisar su huella y las métricas por intención, entidad, operación y riesgo, y registrar AP1218 conforme a P163 con revisión selectiva de casos ambiguos, críticos o de baja confianza.
- [ ] **ML06-02 · Habilitar la evaluación congelada.** Tras firmar ML06-01, autorizar acceso de evaluación a test y holdout congelados para ese candidato, con SHA, huellas de ambas particiones y responsable. Propuesta: autorizar exclusivamente el protocolo ML06.05, conservar las particiones y registrar resultados. La selección o activación del modelo requiere su propia decisión.

Actualmente faltan T-023 y la propuesta final. Dejar ambas casillas sin marcar hasta contar con sus entradas. Referencia: [ML06](tareas/ML06.md).

### T-024a · Entrega de la propuesta de calibración

**DECISIÓN HUMANA PENDIENTE**

La firma aplicable a los umbrales es **ML06-01**, en [T-024](#t-024--ml0604-y-evaluación-congelada). Propuesta: mantener la calibración como candidata. Para entregar T-024a, primero integrar T-023, recalcular solo en validación y registrar propuesta, método, métricas por riesgo, huella y SHA. La entrega de la propuesta es un requisito técnico y precede a la firma.

### T-024b · Evaluación por riesgo y reserva cerrada

**DECISIÓN HUMANA PENDIENTE**

Las firmas aplicables son **ML06-01** y **ML06-02**, en [T-024](#t-024--ml0604-y-evaluación-congelada). Propuesta: evaluar en validación cuando estén T-023 y el SHA de T-024a incorporado a la rama padre. Mantener test y holdout cerrados hasta ambas firmas. No ajustar umbrales con esas particiones.

### T-029 · Staging AWS y G10–G12

**DECISIÓN HUMANA PENDIENTE.** Las casillas se firman en el [PR #101](https://github.com/osbaldoXxC/angendaVirtual/pull/101).

Propuesta: acotar I01 al Terraform reproducible y a la evidencia local. Transferir a T-030/I02 el ingreso privado con TLS y S3, la carga real en ARM64, la recuperación operativa y el costo inclusivo. La excepción de alcance y las autorizaciones de operación son firmas separadas. I02 mantiene la obligación de aportar evidencia antes de entregar.

### T-031 · G13 y entrega manual

**DECISIÓN HUMANA PENDIENTE**

- [ ] **T031-01 · Responsables.** Designar administrador técnico y suplente con cuentas separadas, responsables del ensayo de retorno y de aprobar la ventana. Propuesta: registrar las designaciones antes de preparar la entrega, con acceso mínimo y sin incluir credenciales.
- [ ] **T031-02 · Promoción a `main`.** Autorizar exclusivamente la promoción del SHA identificado de `develop` después de integrar T-030/I02 y comprobar los gates aplicables. Propuesta: esperar el informe de I02, la evidencia y la revisión del mismo SHA.
- [ ] **T031-03 · Publicación de artefactos.** Autorizar la publicación manual del artefacto aprobado, por SHA/digest y destino. Propuesta: firmar después de la promoción autorizada y conservar el artefacto vigente y el de rollback.
- [ ] **T031-04 · Despliegue manual.** Autorizar un despliegue concreto con entorno o dominios, SHA/digest, operador, ventana, aviso y criterio de retorno, con respaldo y rollback ensayados. Propuesta: conceder una firma separada para la versión y ventana verificadas.
- [ ] **T031-05 · Restauración u otra intervención.** Si la entrega la requiere, autorizar cada acto concreto por separado con destino, respaldo, responsable, criterio de activación y evidencia de reconciliación. Propuesta: no conceder un permiso general de restauración ni de cambio operativo.

La ruta `docs/operacion/ENTREGA-I03.md` ya está delimitada. Esta lista prepara la firma sin iniciar la planificación operativa. Referencia: [I03](tareas/I03.md).
