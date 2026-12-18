# Laboratorio M02 en Android

La entrada `fixture.tsx` monta el `MobileApp` de esta rama con LOGIN,
renovación, citas y avisos ficticios. Sustituye `fetch` en el proceso y
rechaza destinos y rutas no contemplados. El botón «Revocar acceso ficticio»
hace que las siguientes consultas de lista o detalle devuelvan 403. Los
endpoints de registro push también devuelven 403. No se habilita un servicio
push ni se acredita autorización del backend.

La entrada no se importa desde `App.tsx`. Para generar el bundle desde la
raíz del repositorio:

```powershell
pnpm --filter @agenda-virtual/mobile exec expo export:embed --platform android --entry-file .maestro/agenda/fixture.tsx --bundle-output <salida>/m02.hbc --dev false --bytecode --max-workers 2
```

Usar un proyecto Android de laboratorio aislado con los módulos nativos
instalados de esta misma revisión, `minSdk=34` y arquitectura `x86_64`.
Incorporar el bundle al APK de laboratorio y registrar SHA-256, firma, revisión,
versión del SDK y parámetros Gradle antes de instalar. El APK antiguo de
T-015 contiene otra revisión y no valida este fixture.

Usar un AVD aislado Android 34 x86_64. Seleccionar explícitamente el serial
`emulator-...` en cada comando ADB y comprobar la API con
`adb -s <serial-emulador> shell getprop ro.build.version.sdk`. No utilizar
el selector de dispositivo físico. Activar modo avión y desactivar Wi-Fi.
Consultar TASKS.md para el resultado de cada revisión ejecutada.

1. Abrir el laboratorio, desbloquear con la credencial ficticia del emulador
   y entrar con `demo@example.invalid`, contraseña `demo` y código
   `ABCDEFGH`.
2. Consultar la cita ficticia. Para comprobar el UUID nativo, cambiar solo su
   título y conservar el inicio exacto que muestra «Inicio sintético»,
   incluidos los milisegundos. Aceptar el impacto antes de guardar y comprobar
   el título en la lista tras refrescarse. Cargar el buzón y abrir el detalle
   «Detalle ficticio M02».
3. Denegar el permiso del sistema si el flujo de push lo solicita y comprobar
   que el buzón interno sigue disponible. No conceder ni registrar un token.
4. Pulsar «Revocar acceso ficticio» y volver a consultar el detalle o la
   lista. Confirmar que desaparece el contenido afectado y se muestra el
   estado de acceso perdido.
5. Pasar a segundo plano y volver. Comprobar bloqueo, limpieza de contenido y
   reanudación solo tras autenticación. Repetir en ambos idiomas y revisar el
   árbol accesible y el foco con las herramientas del emulador disponibles.

Anotar PASS, FAIL o NO EJECUTADO por escenario y la API realmente utilizada.
iOS, lectores nativos y equipos físicos quedan como deuda de matriz en I02. El fixture
no cubre un servidor real, desconexión real ni carreras de respuestas tardías;
los casos simulados de sesión, 401, 403, paginación y permisos se encuentran
en `apps/mobile/tests/notification-inbox.test.mjs`.
