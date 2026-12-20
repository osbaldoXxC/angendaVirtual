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

## Medición ampliada con S02 integrado

**G05 PARTIAL.** En el árbol de `ca0dd011c8e9b9afb21927dcb15d9b8545b328cb`, `pnpm test:coverage:all` ejecutó 571 pruebas con 64 omitidas por condiciones de entorno (73 archivos verdes, 5 omitidos). La configuración amplió la selección a suites Vitest de raíz, aplicaciones y paquetes. Se ejecutó en Windows AMD64 con Vitest 5.1.1, zona UTC y PostgreSQL 18.7 en loopback, imagen `postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`. Las suites se ejecutaron en serie porque varias comparten el singleton de coordinación en la base sintética. Se detuvo la instancia al terminar.

| Métrica | Cubierto / total | Cobertura |
| --- | ---: | ---: |
| Sentencias | 5.366 / 27.041 | 19,84 % |
| Ramas | 3.972 / 28.647 | 13,86 % |
| Funciones | 808 / 3.897 | 20,73 % |
| Líneas | 5.064 / 24.361 | 20,78 % |

SHA-256 del resumen `f2be9acbdb2039f455d62898fff032720b28e2720f731f065bcbf5e3de05d0fb` y del mapa V8 `dba900ff3a1874c95f7b24acac2bbd6edd73e8e7aa841dfee50aac122dcad70e`.

En el mismo árbol, `W01_COVERAGE=1 node --test apps/web/tests/calendar-navigation.test.cjs` registró 15 pruebas verdes en Microsoft Edge 158.0.4370.45. El alcance W01 de siete fuentes obtuvo 712/785 líneas (90,70 %), 147/162 funciones (90,74 %), 900/1.061 ramas (84,82 %) y 740/849 sentencias (87,16 %). Es una medición acotada a W01, con su propio mapa de contadores. Falta la agregación V8/Istanbul con mapa compatible y la cobertura de los recorridos web y móvil restantes. El 80 % global de cada métrica sigue pendiente.
