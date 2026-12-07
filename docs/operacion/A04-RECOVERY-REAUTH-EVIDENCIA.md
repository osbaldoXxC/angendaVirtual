# A04 — evidencia parcial de reautenticación para regenerar códigos

Estado: PARCIAL. Evidencia del servicio de dominio con PostgreSQL sintético;
no implementa HTTP ni verifica operación con datos reales.

Base revisada `a020066`; fast-forward sin cambios de código a `610fa6f`.
`createRecoveryReauthService` exige sesión vigente y contraseña actual para
iniciar verificación por correo de propósito de regeneración. La comprobación
correcta emite un comprobante opaco, almacenado como digest y ligado a la
sesión/desafío, con vigencia de cinco minutos y uso único. La regeneración
vuelve a validar sesión y comprobante y reemplaza el conjunto dentro de una
transacción: los códigos anteriores solo se revocan cuando se crea el nuevo
conjunto; si falla la inserción, se revierten tanto la rotación como el consumo
del comprobante.

La suite cubre límites de sesión, actor y entrada; intentos de OTP y reenvío;
vencimiento exacto del comprobante; revocación de sesión; uso único incluso con
regeneraciones concurrentes; y rollback real de la rotación. Cubre también
cuentas históricas con marcador `NULL` que sí tienen códigos previos y el conteo
de entrada malformada solo contra el desafío de su propietario. La matriz
previa de recuperación reunió 20 pruebas en cuatro archivos, con gate de ramas
77.04%; no se declara gate global PASS.

Verificación final: Windows, Node `24.22.3`, PostgreSQL `18.7` sintético en
loopback y datos ficticios; `prisma migrate deploy`: 17 migraciones PASS.
Filtro dirigido de `recovery-reauth.ts` y
`recovery-reauth.integration.test.ts`: 13 pruebas PASS. V8: 148/165 sentencias
(89.69%), 103/122 ramas (84.42%), 26/26 funciones (100%) y 135/142 líneas
(95.07%). Lint, typecheck, formato y `git diff --check`: PASS.

El alcance demuestra el servicio de dominio y la transacción en este entorno
sintético; no cubre ruta/pantalla HTTP, proveedor real ni producción. No cierra
A04 ni G05.
