# T-020 · Aprobación del registro de ML02

El propietario del proyecto (`osbaldoXxC`) aceptó expresamente el registro [2bdce1f](https://github.com/osbaldoXxC/angendaVirtual/commit/2bdce1f4cde8e0bf879b6b5cf9ca523fbc13f212) el 15 de diciembre de 2026. Se aplica la opción B. Se cierra T-020 y se habilita T-021 para experimentos locales con datos ficticios y supervisión débil trazable.

## Evidencia del registro

La máquina A documentó en Windows con Python 3.12.4 sobre `cf7d345` ocho pruebas dirigidas del piloto (3), preanotación (3) y reserva independiente (2). La evidencia cubre parcialmente AP887, AP889 y AP1219. El [piloto](../../packages/agenda_nlu/data/pilot/manifest.json) contiene 500 frases incluidas en el [corpus de 5 000](../../packages/agenda_nlu/data/corpus5000/manifest.json). La reserva congelada `holdout-v1.txt` contiene 502 casos separados del entrenamiento.

## Revisión posterior pendiente

El propietario mantiene pendiente AP1218 para casos ambiguos, críticos o de baja confianza y la muestra independiente. Registrar las decisiones posteriores con su versión y procedencia. Esta aceptación administrativa conserva `annotations_approved: false` y no acredita una revisión humana de etiquetas. Se mantienen los controles de datos, métricas, umbrales y publicación.
