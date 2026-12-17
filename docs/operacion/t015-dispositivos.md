# T-015 · Sesión móvil y dispositivos

**17 de diciembre de 2026 · Máquina A · M01 parcial.** Código `57fe603`, base de integración `62854f5`, PR #83. Windows, Expo 58.1.2, React Native 0.88.2. Datos ficticios. Sin distribución, servicios externos de pruebas ni cambios de dependencias.

## Decisión y límite de la evidencia

El 17 de diciembre el usuario aceptó la sesión verificada en el emulador AOSP Android 14/API 34 como evidencia suficiente para **habilitar T-027 local en Android con datos ficticios**. Esta decisión sustituye la condición previa de disponer de un teléfono físico para ese avance. No se instaló software en el teléfono ni se redujo el mínimo de producto.

La entrega parcial de M01.03–04 se justifica por una dependencia técnica de ML09. La Máquina B necesita el bloqueo del transporte de sesión en la base común para probar la interrupción y el descarte de respuestas tardías en su flujo local. B conserva el lease de T-027 y su PR #90. La evidencia acredita la sesión emulada. B debe verificar por separado la integración de voz, incluidos los límites de duración y tamaño y la eliminación de los buffers en memoria.

La excepción no autoriza captura real, datos personales, publicación ni cierre de T-015, T-027 o G08. La revisión de iOS, accesibilidad nativa, micrófono, push y demás pruebas físicas siguen abiertas para la validación final.

| Control | Resultado | Evidencia y límite |
| --- | --- | --- |
| AP1163 | PASS unitario | Al fallar la limpieza se bloquea el transporte. Ante pérdida de red o fallo de lectura, el cierre no afirma revocación remota. |
| AP1164 y AP1165 | PARTIAL | En AOSP 14/API 34 x86_64 se denegó el acceso sin credencial. Con huella virtual, LOGIN mostró la cita 1. Tras Inicio y regreso apareció la pantalla bloqueada. La autenticación permitió ver la cita 2. Tras detener y reabrir el proceso se exigió autenticación y apareció la cita 3. Tras cerrar sesión y repetir el reinicio se exigió LOGIN. Renovación simulada con almacenamiento nativo. Sin prueba de vigencia offline. |
| AP696, AP765 y AP1166 | NO EJECUTADO en hardware | ADB detectó un Android por USB. El APK ARM64 es incompatible con el nivel de API y las ABI disponibles. Faltan transiciones y vistas previas del sistema, biometría y almacenamiento reales, permisos y suspensión. También quedan TalkBack, VoiceOver, micrófono, push y pruebas de offline cifrado según alcance. |
| AP766 | PARTIAL | Revisión estática de iOS y exportación Hermes. Mínimo de producto pendiente. |

## Comprobación física de compatibilidad · 17 de diciembre de 2026

Con el código de `e59734b`, `node apps/mobile/tests/t015/physical-check.mjs` detectó un único teléfono autorizado por USB. PASS de conexión. Resultado `UNSUPPORTED_API`, `arm64: false`, `OLDER_THAN_REFERENCE` y sesión `NOT_RUN`. El sistema informa Android 10/API 29 y admite únicamente aplicaciones ARM de 32 bits. El nivel de parche es de 2020. El modelo no figura en las listas mensuales ni trimestrales consultadas en el boletín del fabricante para México. Esto no determina si existe una actualización puntual. El informe público omite identificadores y el modelo del equipo.

El comando `aapt dump badging` confirmó que el APK ARM64 exige API 34 y `arm64-v8a`. No se intentó instalar ese APK. Una prueba automatizada adicional con datos sintéticos cubre ambas incompatibilidades simultáneas. El mínimo de producto permanece en Android 14 y la evidencia física de esa versión o posterior sigue pendiente. PASS de las 26 pruebas dirigidas con el comando Vitest de la sección de regresiones, TypeScript del diagnóstico, `pnpm format:check` y `pnpm verify`.

## Prueba física Android pendiente para G08

1. Usar un Android de pruebas con API 34 o posterior y ABI arm64-v8a. Conectar por USB de datos, desbloquear y aceptar la autorización de depuración en el equipo. No compartir PIN, plantillas biométricas, identificadores ni capturas personales.
2. Con el SDK en `ANDROID_HOME` o ADB en PATH, ejecutar `node apps/mobile/tests/t015/physical-check.mjs`. Consulta propiedades del sistema y omite identificadores. Salida 2 si no hay un único candidato, 1 ante error de ADB. `USB_CANDIDATE` indica compatibilidad preliminar. La detección de emuladores es heurística y el informe siempre mantiene `physicalSession: NOT_RUN`.
3. Comparar SHA-256 y firma del APK ARM64 con el artefacto verificado. Comprobar con `adb -d shell pm path org.agendavirtual.t015lab` que no se sobrescribirá una instalación. Si ya existe, detener la instalación y revisar su procedencia. Instalar con `adb -d install --no-incremental Agenda-T015-physical-arm64.apk` y abrir con `adb -d shell am start -W -n org.agendavirtual.t015lab/.MainActivity`. Sin concesión automática de permisos.
4. Verificar el aviso de laboratorio y el arranque bloqueado. Cancelar el desbloqueo y confirmar que sigue cerrado. El titular se autentica en el teléfono cada vez que Android lo solicite. Usar exclusivamente la cuenta ficticia `demo@example.invalid`, clave de muestra `demo` y código ficticio `ABCDEFGH`. La cita numerada aparece en **Citas cargadas**. Las consultas de intervalo con y sin hora están fuera del simulador HTTP y muestran error de carga.
5. Confirmar la secuencia 1 → Inicio y recientes → bloqueo → autenticar → 2 → reiniciar el proceso de laboratorio → bloqueo → autenticar → 3. Comprobar que la vista previa nunca muestra la cita. Cerrar sesión, reabrir y comprobar que tras autenticar se exige un nuevo LOGIN. Si hay exposición o se omite un bloqueo, registrar FAIL y conservar la restricción. No cambiar credenciales ni el sistema del teléfono.
6. Registrar fecha, SHA, API, ABI, nivel de parche, contraste con fabricante y PASS/FAIL por paso, sin datos identificativos. Conservar esta validación como evidencia independiente para G08. La integración local sintética de T-027 puede avanzar con el emulador.

## Construcción de laboratorio

Entrada Metro independiente `apps/mobile/tests/t015/fixture.tsx`. Monta `MobileApp`, LocalAuthentication y SecureStore. Sustituye fetch en el proceso de prueba con respuestas en memoria, rechaza destinos ajenos y simula tres credenciales rotativas. La aplicación normal no importa esta entrada. El ensayo no acredita autorización del servidor, revocación real ni persistencia del servidor tras reiniciar.

En el proyecto nativo de laboratorio aislado, paquete `org.agendavirtual.t015lab`, soporte de desarrollo desactivado y copia de seguridad deshabilitada, se usaron JDK 17, Gradle 9.4.1 y SDK 37. El paquete es de depuración y se limita al ensayo. Desde el proyecto Android y desde la raíz del repositorio, respectivamente, se ejecutaron los siguientes comandos con una ruta de salida externa para el bundle.

```text
gradlew.bat :app:assembleDebug --offline --no-daemon --max-workers=3 -PreactNativeArchitectures=arm64-v8a -Pandroid.minSdkVersion=34 -Pandroid.compileSdkVersion=37 -Pandroid.targetSdkVersion=36
pnpm --filter @agenda-virtual/mobile exec expo export:embed --platform android --entry-file tests/t015/fixture.tsx --bundle-output <salida>/physical.hbc --dev false --bytecode --max-workers 2
```

Se sustituyó el bundle de las bases de laboratorio ARM64 y x86_64, retirando las firmas anteriores, alineando con `zipalign -P 16` y firmando con la clave de depuración local. PASS de `apksigner verify --verbose` (v3), alineación y ABI. Solo se ejecutó x86_64 en AOSP de solo lectura. Se cerró el emulador descartable. Los binarios se conservan fuera del repositorio.

| Artefacto | SHA-256 |
| --- | --- |
| physical.hbc | `96d1c15664a7daa3c350e3dde8517134db9e3b18c794cb8646888a6573dca4ee` |
| Agenda-T015-physical-arm64.apk | `58101bedac1a7ac6afe54c13122e841a39e97994eaa63317d8d46eca0597e09c` |
| Agenda-T015-physical-x86_64.apk | `8b80b263a5cab3aeadd83cc4b6431d39198079c462a9da1dcae258b647e9a275` |

## Auditoría iOS

- PASS de `pnpm --filter @agenda-virtual/mobile exec expo export --platform ios` en modo local. Los podspec instalados de SecureStore 58.0.4, LocalAuthentication 58.0.3, SQLite 58.0.18 y Notifications 58.1.11 y la plantilla de Expo apuntan a iOS 16.4. Este dato técnico no fija el mínimo de producto.
- Se aplicaron los plugins instalados mediante `getPrebuildConfigAsync` y `compileModsAsync` sobre una copia de la plantilla iOS de Expo con identificador de laboratorio. Se inspeccionaron Info.plist, Podfile.properties.json y entitlements. Face ID tiene descripción, SQLCipher está habilitado y push declara entorno de desarrollo. La plantilla procesada deja `NSAllowsArbitraryLoads=false` y `NSAllowsLocalNetworking=true`. La introspección sin plantilla produjo un valor diferente. Revisar el binario firmado antes de certificar. Falta descripción de micrófono en iOS y el APK de ensayo no incluye RECORD_AUDIO.
- El refresh se guarda con `WHEN_UNLOCKED_THIS_DEVICE_ONLY` y `requireAuthentication`. La implementación Swift usa `biometryCurrentSet`. El desbloqueo de interfaz permite el código del dispositivo. Verificar en iPhone qué ocurre al cancelar, carecer de biometría, cambiarla o rotar la credencial. `AppState` bloquea el transporte e invalida las respuestas pendientes al salir de activo. La vista previa del SO necesita verificación física.
- **NO EJECUTADO** en Xcode o iPhone. Para continuar, usar [Xcode compatible](https://developer.apple.com/xcode/system-requirements) y una [compilación nativa en dispositivo](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device). La [documentación de SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) advierte sobre la limitación biométrica de Expo Go.

## Parches y regresiones

- Comparar el nivel Android con el [boletín de diciembre](https://source.android.com/docs/security/bulletin/2026/2026-12-01) y el boletín aplicable del fabricante. La fecha 2026-12-05 es una referencia de esta auditoría. El emulador usa 2023-09-05, anterior a esa referencia. El teléfono examinado declara un parche anterior a la referencia. Falta verificar un equipo compatible y contrastarlo con el fabricante. Para iOS, contrastar versión y compilación con [actualizaciones de Apple](https://support.apple.com/en-us/100100) según el modelo soportado. No se instalaron parches.
- `pnpm audit --prod --json` devolvió dos avisos moderados, cero altos y cero críticos. `minimatch@10.2.6` llega por `@expo/fingerprint@0.22.0`. No se observó uso de [optimización de nivel 2](https://github.com/advisories/GHSA-g3hv-75wg-m249) ni de [escape](https://github.com/advisories/GHSA-c859-jr93-m5j4) en el código revisado de fingerprint. Los avisos siguen abiertos. Evaluar actualización compatible del padre antes de forzar un salto mayor.
- PASS de `pnpm verify` (Vitest 226 pasaron y 30 omitidas, web 5 pasaron), `pnpm format:check`, `pnpm --filter @agenda-virtual/mobile exec tsc --noEmit` y TypeScript estricto específico de la entrada y las pruebas. Se completaron cuatro etiquetas de sesión en español e inglés que faltaban en el chequeo móvil.
- PASS de 25 pruebas con `pnpm exec vitest run apps/mobile/tests/t015/physical-check.test.ts apps/mobile/src/session/mobile-session.test.ts --coverage --coverage.reportsDirectory=coverage/t015-local --coverage.include=apps/mobile/src/session/mobile-session.ts`. V8 de ese archivo únicamente, 87.17 % sentencias, 84.33 % ramas, 80.76 % funciones y 94.94 % líneas. G05 agregado permanece parcial.

## Revalidación del corte después de la revisión independiente

En `8c11e00` se corrigió el fallo detectado en revisión. Tras LOGIN o reanudación, una consulta de sesión fallida bloquea el transporte y limpia la pantalla privada. Un fallo de una generación anterior se descarta sin bloquear la nueva. Se verificaron errores de red, JSON inválido, identificador vacío, HTTP 401 y 503, respuesta válida y un error tardío.

- PASS de `pnpm verify`, `pnpm format:check`, TypeScript móvil y las 33 pruebas dirigidas con el mismo comando de cobertura. La campaña independiente repitió las 33 pruebas y el chequeo móvil. V8 solo de `mobile-session.ts`, 89.20 % sentencias, 86.59 % ramas, 82.14 % funciones y 96.55 % líneas.
- Con `expo export:embed` sobre la misma entrada de laboratorio se generó `validated.hbc` SHA-256 `fe961568964106d2849838904e86935bada9abbb2d57071dee8bd08bd0f95dff`. El APK `Agenda-T015-validated-x86_64.apk` SHA-256 `91b412d89fa38c8da0712ae4aa3f705aa3f945ea1cfd09ea83a418d878fe5733` pasó firma v3 y alineación. Los binarios previos corresponden al ensayo anterior.
- Repetición en AOSP Android 14/API 34 x86_64 de solo lectura. PASS de arranque bloqueado, LOGIN con datos ficticios, cita 1, bloqueo al volver desde Inicio, desbloqueo con huella virtual y cita 2, reinicio del proceso, nuevo bloqueo, cita 3, cierre y exigencia de LOGIN tras otra reapertura. El emulador se cerró al terminar. Los fallos de red y formato se inyectaron en pruebas unitarias.
