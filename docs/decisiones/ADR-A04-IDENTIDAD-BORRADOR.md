# A04 — Diseño inicial de identidad y autorización

Estado: diseño en preparación. No habilita rutas, sesiones ni uso de datos reales.
Base: A03 integrada parcialmente en `82e119ea345fba3114588d09fa17bd4a5aae0601`.
El aislamiento autenticado de A03 y los gates G04/G05 siguen sin demostrar; se
prepara A04 para resolver esa dependencia de evidencia sin declarar A03 cerrado.

## Contraseñas

- Respetar mínimo de 12 caracteres, frases y espacios, sin recortar ni truncar.
  Como decisión técnica para el diseño, admitir hasta 256 puntos de código
  Unicode y rechazar explícitamente entradas más largas antes de procesarlas.
- Aplicar NFC coherentemente antes de verificar y generar hashes; versionar la
  política para que un cambio futuro no bloquee cuentas existentes. Probar
  equivalencias Unicode y conservar espacios. Nunca registrar el secreto.
- Seleccionar Argon2id con sal aleatoria única y parámetros versionados. El
  mínimo de referencia propuesto es memoria 19 MiB, dos iteraciones y un grado
  de paralelismo; medir capacidad, concurrencia y latencia en el entorno objetivo
  antes de fijar parámetros definitivos. No implementar el algoritmo propio.
- Comprobar la contraseña completa contra una lista local verificada de valores
  comprometidos, sin enviar el texto ni derivados a proveedores. La fuente,
  licencia, privacidad, integridad y actualización de esa lista siguen sin
  resolver; ante ausencia o fallo, bloquear alta y cambio en lugar de aceptar.
- NIST recomienda al menos 15 caracteres cuando la contraseña es factor único;
  el diseño aprobado del proyecto permite 12 y usa correo como segundo paso,
  que NIST no considera autenticador fuera de banda. No afirmar conformidad
  NIST ni AAL2; evaluar el riesgo y la política antes de producción.

## Desafíos, sesiones y revocación

- LOGIN: código de ocho caracteres del alfabeto aprobado, caducidad estricta
  de 600 segundos y cinco errores máximos. Emitir, verificar, consumir y
  contabilizar errores bajo transacciones serializables o bloqueos equivalentes.
  No emitir acceso completo antes de verificar identidad, propósito y desafío.
- No almacenar códigos en claro ni en logs; usar primitivas criptográficas
  auditadas y secretos separados. Diseñar la entrega sin persistencia de texto
  claro y la gestión de claves antes de conectar cualquier proveedor.
- Aislar los propósitos LOGIN y APPROVAL; conservar los plazos y cuotas propios
  de cada uno. El reenvío debe invalidar el código anterior sin restaurar los
  intentos. El primer reenvío y límites adicionales siguen pendientes; no
  habilitar reenvío hasta resolverlos.
- Máximo cinco sesiones completas por cuenta; la sexta requiere selección
  explícita y revocación atómica de una anterior. Access de 15 minutos y refresh
  absoluto de 30 días con rotación, detección de reutilización y revocación de
  familia. Cada petición valida sesión, actor, vínculo, objeto y versión.
- Cambio o recuperación de contraseña revoca todas las sesiones y sus familias
  de forma atómica con el cambio; exigir de nuevo LOGIN completo. No añadir
  vencimiento por inactividad ni extender plazos offline.
- Mantener deshabilitada la recuperación excepcional sin correo ni códigos
  mientras falten protocolo, operadores, evidencias, canales y controles.

## Verificación y límites

AP101–AP108: expiración estricta, cinco errores, consumo único y carreras;
AP109–AP110: diez códigos y consumo concurrente; AP483–AP490: política de
contraseña, bloqueo por detector fallido y revocación atómica. Todos están NO
EJECUTADOS en A04. Añadir pruebas multiowner, anti-IDOR, refresh single-flight,
CSRF y revocación antes de habilitar acceso. Los resultados locales ficticios
no sustituyen revisión jurídica ni aceptación del riesgo del correo.

Fuentes: `docs/backend/CODIGO-CORREO-Y-RECUPERACION.md`,
`docs/backend/SESIONES-Y-REAUTENTICACION.md`, `docs/gobierno/tareas/A04.md`,
[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
y [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html).
