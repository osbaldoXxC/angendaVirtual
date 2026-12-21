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

### Custodia preparada y brecha por superficie

En `e3ae94b`, la campaña sintética con custodia PostgreSQL registró 601 pruebas verdes y 34 omitidas. El clúster temporal ejecutó 78 migraciones y admitió transacciones preparadas. Se usó `127.0.0.1:55497/agenda_test` sin parámetros de URL para respetar los validadores de aislamiento de las fixtures. Comando `pnpm test:coverage:all --test-timeout 15000 --coverage.reportsDirectory=coverage/prepared-v8`. El primer ensayo en el puerto correcto excedió los 5 s de Vitest en el caso HTTP de recordatorios civiles. Se repitió con 15 s para la campaña instrumentada, conservando todas las aserciones y sin cambiar el límite de los tests normales.

| Ámbito V8 | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Backend | 4.805/9.720 | 680/1.125 | 3.780/8.417 | 5.097/10.635 |
| Móvil | 1.108/8.045 | 236/1.538 | 1.103/11.294 | 1.175/9.046 |
| Web | 0/6.523 | 0/1.223 | 0/8.888 | 0/7.280 |
| Paquetes | 21/73 | 1/11 | 13/48 | 22/80 |
| Global | 5.934/24.361 (24,35 %) | 917/3.897 (23,53 %) | 4.896/28.647 (17,09 %) | 6.294/27.041 (23,27 %) |

SHA-256 del resumen `fc77b34dd9305b6bccc351f681d8b80bf86c519aaf6efc6f3f38f1ce6a0e4e2f` y mapa `cc88284a9cb502fc50012cb27450dc4eba93a650dc5d5fd83e25a06f4cca0470`. Los ensayos web que lanzan Edge no vuelcan contadores al proceso V8 de Vitest. La medición separada W01 anterior acredita ejecución web y permite identificar la brecha de instrumentación. G05 sigue PARTIAL.

### Cobertura E2E de Edge vinculada al SHA

En `c73c4c0`, las 20 pruebas Node/Edge existentes pasaron bajo captura V8 en Microsoft Edge 158.0.4370.45. Se recogieron 21 páginas y cuatro compilaciones esbuild. Los mapas se resolvieron a las fuentes originales y sus bytes coincidieron con el inventario Git antes y después de la captura. No se modificaron los escenarios, las aserciones ni el flujo normal de `pnpm verify`. El informe comprobó 85 fuentes de aplicación distintas, de las 326 del inventario global.

| Compilación | Páginas | Fuentes | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Aplicación web | 18 | 85 | 1.682/6.660 | 286/1.254 | 1.697/8.790 | 1.725/7.364 |
| Conversación NLU | 1 | 10 | 753/900 | 133/158 | 810/1.078 | 796/999 |
| Aclaración de hora | 1 | 3 | 64/65 | 8/8 | 52/61 | 67/70 |
| Aclaración de día | 1 | 2 | 58/60 | 6/6 | 56/66 | 60/66 |

Para repetir desde el raíz Git limpio, asignar `AGENDA_EDGE_COVERAGE_RAW` a un directorio temporal vacío y ejecutar:

```powershell
node --import ./experiments/coverage-edge-preload.mjs --test apps/web/tests/calendar-navigation.test.cjs apps/web/tests/nlu-conversation.test.cjs apps/web/tests/local-voice-feedback.test.cjs
node experiments/coverage-edge-report.mjs $env:AGENDA_EDGE_COVERAGE_RAW <ruta-de-salida-json>
```

Para incluir los recorridos I02 de edición y recordatorios, usa el mismo directorio temporal. Antes de ejecutar el convertidor, configura `AGENDA_I02_EDGE=1` y ejecuta `pnpm exec vitest run apps/web/tests/i02-coverage.test.tsx`. El colector también aplica a estas páginas el cotejo de las fuentes con Git. La campaña puede incluir axe si se configura `AGENDA_W02_AXE_SCRIPT`.

SHA-256 del informe `d32baea8da6dbc088b8a868f295891bd19e49719e4d1480c05ffd869ad420bb6`. Las cuatro filas se conservan como evidencia E2E. Diez fuentes se repiten y dos presentan mapas de elementos distintos entre compilaciones (`NluClockClarification.tsx` y `NluWeekdayClarification.tsx`). Las cifras no se suman ni se trasladan al global de Vitest. G05 sigue parcial hasta medir y verificar la agregación del candidato completo con las cuatro métricas exigidas.

### Inventario completo de Vitest verificado contra Git

En `5057c56`, el colector comprobó las **327 fuentes** del mapa V8 frente al árbol Git limpio y verificó el SHA y los bytes del mismo árbol al terminar. Se reprodujo íntegro el mapa de la campaña anterior, SHA-256 `cc88284a9cb502fc50012cb27450dc4eba93a650dc5d5fd83e25a06f4cca0470`. Incluye `apps/mobile/.maestro/agenda/fixture.tsx`, que Vitest seleccionaba y el selector previo del inventario omitía por estar en un directorio oculto. Ambos selectores ahora usan la semántica de Vitest. Se conserva la prueba negativa que rechaza fuentes de aplicación inadvertidamente ignoradas.

Pasaron 602 pruebas con custodia preparada y 34 omisiones por condiciones de entorno, PostgreSQL 18.7 desechable y 78 migraciones. Comando desde el worktree limpio, una vez asignadas las variables del clúster sintético:

```powershell
node experiments/coverage-collect.mjs v8 <ruta-nueva-del-reporte-json>
```

Las cifras globales son las de la campaña de custodia anterior. G05 sigue parcial. El informe de Edge permanece separado. El proveedor Istanbul es una dependencia opcional de Vitest y requiere la autorización del proyecto para instalarse. El colector rechaza la medición si falta ese proveedor, antes de lanzar la suite. [Documentación de cobertura de Vitest](https://vitest.dev/guide/coverage#coverage-providers).

### Primera campaña con ambos proveedores y las nuevas suites I02

En `c0f974c`, V8 e Istanbul 5.1.1 ejecutaron por separado la misma configuración sobre PostgreSQL 18.7 sintético con custodia preparada. Cada campaña registró **608 pruebas verdes y 34 omitidas** y conservó las mismas 327 fuentes verificadas de Git. Las nuevas suites cubrieron renovación web concurrente, ausencia de reenvío de mutaciones, revocación antes de responder a una lectura condicional, búsqueda aislada entre dos propietarios y comprobación móvil de propietario, versión y recibo de aprobación.

| Proveedor | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| V8 | 6.020/24.361 (24,71 %) | 942/3.897 (24,17 %) | 4.976/28.647 (17,37 %) | 6.392/27.041 (23,64 %) |
| Istanbul | 5.998/24.382 (24,60 %) | 936/3.891 (24,06 %) | 4.959/28.647 (17,31 %) | 6.370/27.062 (23,54 %) |

Comandos: `node experiments/coverage-collect.mjs v8 <v8.json>` y `node experiments/coverage-collect.mjs istanbul <istanbul.json>`, en clústeres independientes preparados en `127.0.0.1:55497`. SHA-256 de los mapas producidos: V8 `b68bc84ed34df5501db139bf8901395082349a07a1d612827be8b0194b362bee`; Istanbul `02b0ba8f09a5ba13c3e21eefe731b693cc198528f25c1a0670c57a7a446430c7`.

El agregado estricto rechazó los mapas en `apps/backend/src/application-http.ts`. Al cotejar todas las fuentes por ruta canónica, 22 coincidieron exactamente y 305 presentaron diferencias de mapa. Entre ellas hay extremos de sentencias con columna final ausente e intervalos distintos para declaraciones. Se conservan las mediciones independientes. Unir contadores de esos mapas sin correspondencia demostrada duplicaría u ocultaría elementos. G05 sigue parcial y el 80 % global permanece pendiente.

### Regresión de paginación y ampliación de escenarios

En `8e42558`, las campañas V8 e Istanbul ejecutaron 612 pruebas verdes cada una con la misma configuración, 34 omisiones por entorno y 327 fuentes verificadas contra Git. El escenario backend recorre cancelación idempotente, eliminación y restauración, primera página de revisiones, cursor válido, rechazo de cursor fuera de rango y aislamiento por propietario. También comprueba las consultas de correcciones y revisiones civiles. Las suites cliente verifican los dos desplazamientos de la hora duplicada por cambio estacional, la vista previa obligatoria de eliminación y los recibos offline inciertos.

| Proveedor | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| V8 | 6.265/24.361 (25,72 %) | 974/3.897 (24,99 %) | 5.262/28.647 (18,37 %) | 6.641/27.041 (24,56 %) |
| Istanbul | 6.245/24.382 (25,61 %) | 968/3.891 (24,88 %) | 5.245/28.647 (18,31 %) | 6.621/27.062 (24,47 %) |

SHA-256 del mapa V8 `e45779a72fab839d325e1b5a543fdc061cd8d95bf2642208b5a78df33630842c` y del mapa Istanbul `7b6f2240e724d553dddbecf8ca76c909f8b7ca1372e77fce64c00a2cfab1b630`. El router de citas temporizadas pasó de 66 a 167 de 644 ramas en V8. Persisten las diferencias de mapa en 305 fuentes. G05 sigue parcial.

### Evidencia combinada de Vitest y Edge en `c607c63`

En el árbol `c607c636dea7e9b7f557280c60b65f0b5251cb33`, Vitest V8 ejecutó 628 pruebas con PostgreSQL 18.7 sintético en `127.0.0.1:55497`, omitió 36 y cotejó las 327 fuentes de aplicación con Git. El primer intento usó un puerto distinto y la prueba web de notificaciones rechazó la configuración. La repetición usó las mismas aserciones. La huella del mapa Vitest es `c6606a33ee42d1a9437fa3c3d41f33bc2214d7b0bbb037ad0ca0e223ce8ab412`.

La captura con Edge 158.0.4370.45 ejecutó las 20 pruebas Node/Edge y registró 21 páginas, cuatro compilaciones y 85 fuentes de aplicación. La huella del informe Edge es `4b6c4d3198a708e361f104ddecb32726511d919bd3995cff322a5afe52b92f64`. Con ambos informes del mismo SHA, `node experiments/coverage-edge-overlay.mjs <vitest.json> <edge.json>` acreditó solo los elementos con rangos completos y correspondencia única en ambos mapas.

| Perfil V8 | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Vitest preparado | 7.233/24.361 | 1.065/3.897 | 6.156/28.647 | 7.647/27.041 |
| Vitest preparado más coincidencias de Edge | 7.266/24.361 | 1.066/3.897 | 6.396/28.647 | 7.681/27.041 |

El diagnóstico añade 33 líneas, una función, 240 ramas y 34 sentencias con los mismos denominadores. G05 sigue parcial por las cuatro métricas globales y la compatibilidad pendiente entre los proveedores.

### Perfil preparado con Redis, voz sintética y Edge

El mismo SHA obtuvo 634 pruebas verdes y 30 omitidas con PostgreSQL 18.7, Redis 8.0.5, el trabajador Python con Vosk y los recorridos opcionales de Edge con axe 4.14.1. La prueba de caché confirmó un acierto con revisión vigente, recuperación desde PostgreSQL ante el error de Redis y denegación tras revocar. Las pruebas de voz usaron audio sintético o un flujo interrumpido de laboratorio.

Para repetir, usar PostgreSQL desechable preparado en el puerto 55497 con `AGENDA_ALLOW_SYNTHETIC_DB=1` y `AGENDA_TEST_PREPARED=1`. Configurar `AGENDA_SYNTHETIC_REDIS_PORT` y un `AGENDA_SYNTHETIC_REDIS_CLI` que entregue el código de salida y la salida estándar de la instancia Redis local. Configurar `AGENDA_STT_SYNTHETIC_LAB` con Python y el modelo Vosk locales, `AGENDA_I02_EDGE=1`, `AGENDA_W02_E2E=1` y `AGENDA_W02_AXE_SCRIPT` con la copia de axe cuya huella valida la suite. Ejecutar `node experiments/coverage-collect.mjs v8 <ruta-nueva-del-reporte-json>` y cruzar el informe con la captura Edge del mismo SHA.

Los primeros intentos del perfil completo detectaron problemas en los lanzadores temporales de Redis. Se corrigió el entorno y la repetición conservó las mismas aserciones. El colector cotejó las 327 fuentes. Huella del mapa Vitest V8 `7ec99c0890342640e39af482cf1e3990e33c36345b4be5b69838c9eac2da06b2`.

| Perfil V8 ampliado | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Vitest preparado | 7.294/24.361 | 1.078/3.897 | 6.197/28.647 | 7.710/27.041 |
| Vitest preparado más coincidencias de Edge | 7.327/24.361 (30,07 %) | 1.079/3.897 (27,68 %) | 6.437/28.647 (22,47 %) | 7.744/27.041 (28,63 %) |

La validación del perfil ampliado se hizo en Windows AMD64. G05 conserva la exigencia del 80 % en cada métrica y el cruce estricto entre proveedores. Las validaciones de hardware y operación real siguen en I02/I03.

### Medición por origen de cada fuente en el árbol combinado

Se volvieron a verificar contra Git las 330 fuentes del árbol de laboratorio `acab93cc99641e4f074244221a8f05537e835d7e`. Con los informes preparados de ese mismo SHA, `aggregateApplicationCoverage` tomó las 94 fuentes bajo `apps/mobile/` de Istanbul y las 236 restantes de V8. Cada informe debe cubrir el inventario completo antes de elegir el mapa por ruta. El cálculo suma elementos cubiertos y totales, con un solo mapa por fuente.

| Líneas | Funciones | Ramas | Sentencias |
| ---: | ---: | ---: | ---: |
| 8.148/25.210 (32,32 %) | 1.220/4.044 (30,16 %) | 6.835/29.441 (23,21 %) | 8.626/28.026 (30,77 %) |

Huellas de los informes originales: V8 `d8d4b26e5259acc662294c63d54fd273239c2864e9598d861a842e6c3ae1fba6` e Istanbul `c19664504f9acc68831dce935b248ffd7e8b502a4d80defe76bf5eb4ceb505bf`. La medición usa Vitest para ambos proveedores. Al volver a ejecutar la unión estricta sobre estos mismos informes, se rechazó el mapa de `apps/backend/src/application-http.ts`. G05 sigue parcial por el 80 % global y la compatibilidad de los mapas compartidos.

### Agregado por ruta con recorridos de Edge tras ML10

En `3cd048b93ddf9f0feaf2437cd7727c7b7bf7fe0c`, V8 e Istanbul cotejaron 331 fuentes y ejecutaron cada uno 690 pruebas con 32 omisiones. Se usaron PostgreSQL 18.7 preparado, Redis 8.0.5, HTTPS local, pesos sintéticos, Vosk y Edge. La captura de Edge del mismo árbol contiene 24 páginas, seis compilaciones y 85 fuentes. Para repetir, ejecutar las dos campañas de `coverage-collect.mjs` y la captura de Edge descritas arriba. Usar los tres informes del mismo SHA.

```powershell
node experiments/coverage-edge-overlay.mjs <v8.json> <edge.json> <istanbul.json>
```

| Perfil | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Vitest por ruta | 8626/25558 | 1291/4103 | 7323/29813 | 9135/28419 |
| Con coincidencias únicas de Edge | 8667/25558 (33,91 %) | 1292/4103 (31,48 %) | 7586/29813 (25,44 %) | 9178/28419 (32,29 %) |

El tercer argumento conserva el mapa Istanbul para móvil y los mapas V8 para las otras fuentes. Cada elemento de Edge exige rangos completos y una coincidencia única. G05 sigue parcial. La unión estricta de los mapas de ambos proveedores sigue rechazando `apps/backend/src/application-http.ts`.

Huellas SHA-256 de los mapas originales de Vitest y del informe de Edge.

- V8 `bd92d25646647d561202aed253560c7d20a8862409cc4480afe9d6de0580a6b7`
- Istanbul `0c261c7cb8ee0ca7482909d10d5770c770bbdcce5eff5972e53d945197cc5b00`
- Edge `c43f4fb0989e770fac83eb6599cdc341daa89a9f1b15266531ea5a06093e3249`


### T-030 · AP763 y G05 · Campaña de cobertura de Máquina A

Medición del 21 de diciembre de 2026 sobre `8389bd9d637b9b563ab2fe925956abc8e792e152` en Windows, Node 24.22.3, pnpm 11.25.0 y Vitest 5.1.1. [Informe por área y huellas SHA-256](cobertura-t030.json). El perfil combinado usa Istanbul para Móvil y V8 para las demás rutas. Ambos informes validaron las mismas 331 fuentes contra Git. Cada fuente aporta un solo mapa y los porcentajes se calculan sobre la suma de contadores, sin promediar porcentajes.

| Área o perfil | Líneas | Funciones | Ramas | Sentencias |
| --- | ---: | ---: | ---: | ---: |
| Web (86) | 6603/6748 (97,85 %) | 1230/1258 (97,77 %) | 8396/9181 (91,44 %) | 7069/7555 (93,56 %) |
| Móvil (94) | 7835/8063 (97,17 %) | 1480/1538 (96,22 %) | 10373/11305 (91,75 %) | 8428/9067 (92,95 %) |
| Backend (148) | 8487/10681 (79,45 %) | 1095/1296 (84,49 %) | 6706/9290 (72,18 %) | 9057/11727 (77,23 %) |
| Paquetes compartidos (3) | 73/73 (100,00 %) | 11/11 (100,00 %) | 47/48 (97,91 %) | 79/80 (98,75 %) |
| **Global por ruta** | 22998/25565 (89,95 %) | 3816/4103 (93,00 %) | 25522/29824 (85,57 %) | 24633/28429 (86,64 %) |
| Global con Edge | 22998/25565 (89,95 %) | 3816/4103 (93,00 %) | 25526/29824 (85,58 %) | 24633/28429 (86,64 %) |

El perfil por ruta ya supera el 80 % en las cuatro métricas. Cada archivo Web y Móvil alcanza el 80 % en cada métrica con denominador positivo, incluidas las entradas Expo y Maestro. Edge solo aporta coincidencias únicas. El histórico de `3cd048b` con Edge registró 33,91 / 31,48 / 25,44 / 32,29 % con servicios auxiliares distintos. En la base `3b6e2fa`, el perfil ordinario de `pnpm test:coverage` dio 14,54 / 14,13 / 10,19 / 13,85 %. Había 81 candidatos Web y 83 de Móvil con menos del 20 % de líneas en el [inventario inicial](candidatos-t030.csv).

#### Recorridos reproducibles

| Alcance | Modelos | Trazas | Casos Vitest añadidos |
| --- | ---: | ---: | ---: |
| [Calendarios](T-030a/) · #125 | 1 | 4 | 42 |
| [Web](T-030b/) · #126 | 54 | 442 | 2795 |
| [Móvil](T-030c/) · #127 | 61 | 482 | 3904 |
| [Backend](T-030d/) · #128 | 23 | 458 | 1470 |
| [Caché](T-030e/) · #129 | 1 | 20 | 28 |
| [Entradas de Móvil](entradas/) · #93 | 1 | 15 | 15 |
| Total | 141 | 1421 | 8254 |

Los modelos finitos usan la API global de tla-ts 0.0.24 para compilar y comprobar invariantes y obtener testigos de alcanzabilidad. Por ejemplo, `node docs/operacion/evidencias/I02/entradas/generate.mjs entry <directorio-existente>` regenera el JSON y exporta los archivos TLA+ y CFG. Los tests parametrizan los recorridos con datos ficticios y verifican resultados de la implementación. Los controles nativos se simulan con Vitest, el runner del repositorio. Esta evidencia no acredita una prueba formal del producto ni una ejecución en dispositivos físicos.

#### Verificación de la integración

Usar una base temporal PostgreSQL 18.7 en 127.0.0.1, puerto 55497 con las migraciones del proyecto, transacciones preparadas, agenda_test sin parámetros de URL, AGENDA_ALLOW_SYNTHETIC_DB=1, AGENDA_TEST_PREPARED=1 y VITEST_MAX_WORKERS=1. Para la captura de proveedores activar también AGENDA_I02_EDGE=1. En árboles limpios de la misma revisión ejecutar los proveedores en serie, cada uno con su propia base. Una ejecución paralela de Istanbul en el puerto 55498 fue rechazada por la prueba de autorización de notificaciones. Se descartó ese intento. Para Edge seguir la captura del apartado anterior.

```powershell
pnpm test:integration --test-timeout 180000
node experiments/coverage-collect.mjs v8 ../v8.json
node experiments/coverage-collect.mjs istanbul ../istanbul.json
node experiments/coverage-edge-overlay.mjs ../v8.json ../edge.json ../istanbul.json
```

La primera ejecución concurrente de integración compitió por el bloqueo de custodia. Con un único trabajador se preserva la concurrencia interna de cada prueba. En la primera medición V8 el plan de consulta eligió el índice compuesto. La preparación de la muestra actualiza las estadísticas antes del plan y tras revertir las filas. Se conservan la consulta, la aserción y los índices. El aviso del empaquetador sobre import.meta en IIFE sigue presente. La agregación por ruta evita mezclar mapas incompatibles. Los demás gates, la deuda operativa y la autorización de uso real se evalúan por separado.

En esta revisión pasaron `pnpm verify` (8652 pruebas Vitest, 37 omitidas, 27 Node/Edge), `pnpm format:check` y `pnpm test:coverage` con V8 ordinario (84,04 / 89,00 / 80,69 / 80,96 %). La integración de PostgreSQL pasó 282 pruebas y omitió 6. Cada proveedor preparado pasó 8940 pruebas y omitió 38. La captura separada con Edge 158.0.4370.45 pasó 27 pruebas y registró 21 páginas, cuatro compilaciones y 85 fuentes. Las ejecuciones se solapan y sus pruebas no se suman. Backend conserva 69 archivos con alguna métrica por debajo del 80 %. El objetivo global se cumplió sin excluirlos.
