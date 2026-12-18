# I02 · Línea base de cobertura V8

**G05 PARTIAL.** Medición sobre `develop` `155142b0c27f22c93ca6a55898582dae443ae911`, Windows AMD64, Vitest 5.1.1 y PostgreSQL 18.7 sintético. El ejecutor se limitó a las suites de la configuración `vitest.full-coverage.config.mjs`. La suite cubre las integraciones del backend y las pruebas de raíz. La instrumentación incluye las fuentes web y móvil, aunque esa configuración no ejecuta sus suites específicas.

Se creó un clúster temporal en `127.0.0.1`, con la base `agenda_test` y 78 migraciones. `AGENDA_ALLOW_SYNTHETIC_DB=1`, `AGENDA_TEST_PREPARED=1` y `VITEST_MAX_WORKERS=1`. Comando `pnpm exec vitest run --config vitest.full-coverage.config.mjs --coverage --coverage.reportsDirectory=<directorio-temporal>`. Pasaron 48 archivos y 355 pruebas. Se omitieron tres pruebas con condiciones de entorno. El intento previo sin clúster se detuvo en 33 suites que requieren base sintética. PostgreSQL se detuvo tras el ensayo.

| Métrica | Cubierto / total | Cobertura |
| --- | ---: | ---: |
| Sentencias | 3.904 / 25.597 | 15,25 % |
| Ramas | 2.684 / 26.991 | 9,94 % |
| Funciones | 565 / 3.652 | 15,47 % |
| Líneas | 3.696 / 23.111 | 15,99 % |

SHA-256 del resumen `7b4a7a5aebaeedc8ce31c1061ea3f88d9256e170938454eca5b91bda8fd63208` y del mapa V8 `51ca7f292f3afbe1235bc7466dbd2d60abe0daeac4ade933ee6c54624059669`.

Faltan las fuentes de cobertura web y móvil, la agregación V8/Istanbul sobre el candidato final y la comprobación de las cuatro métricas frente al 80 %.
