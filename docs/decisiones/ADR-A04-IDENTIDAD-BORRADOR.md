# A04 — Diseño inicial de identidad y autorización

Estado: diseño en preparación. No habilita rutas, sesiones ni uso de datos reales.
Base: A03 integrada parcialmente en `82e119ea345fba3114588d09fa17bd4a5aae0601`.
El aislamiento autenticado de A03 y los gates G04/G05 siguen sin demostrar; se
prepara A04 para resolver esa dependencia de evidencia sin declarar A03 cerrado.

## P150 — identidad de correo aprobada parcialmente

El usuario aprobó conservar literalmente el local-part y normalizar solo el
dominio a IDNA ASCII/minúsculas. No se modifican puntos, sufijos `+`, mayúsculas
ni forma Unicode del local-part. El helper `apps/backend/src/email-identity.ts`
usa `node:url.domainToASCII`, convierte a minúsculas y rechaza componentes
vacíos o dominios que el runtime rechaza; recibe local-part y dominio por
separado y deliberadamente no implementa gramática ni parser de direcciones.
Node documenta que `domainToASCII` produce serialización Punycode y devuelve
cadena vacía para dominio inválido; ver [API URL de Node.js](https://nodejs.org/api/url.html#urldomaintoasciidomain).

Los formatos y la vigencia/límites del desafío de registro quedaron aprobados y
se anotaron en `docs/backend/CODIGO-CORREO-Y-RECUPERACION.md`. P150 permanece
abierto para unicidad/cuentas no verificadas, parser/entrada, rotación y
entrega, cambio de correo, recuperación y comprobantes de reautenticación. El
helper no conecta ni habilita un flujo.

El helper `apps/backend/src/registration-code.ts` usa `randomInt` de
`node:crypto` para ocho caracteres del alfabeto aprobado A–Z/2–9; deriva
HMAC-SHA256 con UUID del desafío y dominio de propósito `REGISTRATION`, y
verifica con comparación de longitud fija en tiempo constante. Esto separa
criptográficamente los digests LOGIN/registro sin afirmar que los flujos,
claves, persistencia o entrega estén implementados. La política de rotación,
comparación de entrada, cuotas durables y retry del envío continúa abierta.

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
- Node 24.22.3 expone `node:crypto.argon2`; en Windows x64, una prueba aislada
  con `argon2Sync` coincidió con el vector Argon2id de RFC 9106 §5.3. Cinco
  ejecuciones secuenciales sintéticas a 19 MiB/2/1 midieron 27.1, 27.5, 28.1,
  29.0 y 28.9 ms en un Intel i7-12650H. El vector usa parámetros de prueba,
  no aptos para contraseñas; el ensayo no mide carga ni el hardware objetivo.
  Una implementación de servidor deberá evitar bloquear el event loop y
  limitar concurrencia, además de verificar recursos y compatibilidad ARM.
- Comprobar la contraseña completa contra una lista local verificada de valores
  comprometidos, sin enviar el texto ni derivados a proveedores. Ante ausencia
  o fallo del detector, bloquear alta y cambio en lugar de aceptar.
- Evaluación documental de fuente (2026-12-04): Have I Been Pwned (HIBP) Pwned
  Passwords es candidato para consulta local. Sus términos permiten el uso
  legal del servicio y de los hashes descargables, incluso en productos
  comerciales, y eximen a Pwned Passwords de atribución. La documentación
  oficial ofrece el corpus completo en SHA-1 o NTLM. El lookup local puede
  calcular SHA-1 únicamente en memoria y buscarlo en el corpus; no requiere
  enviar contraseña ni hash a HIBP. No usar la API de rangos desde el flujo de
  alta/cambio porque transmite un prefijo derivado.
- El descargador oficial valida cada rango contra `Content-MD5` recibido por
  HTTPS y conserva ETags para actualizaciones incrementales. Esto detecta
  corrupción de transferencia, pero no es una firma del corpus ni una
  verificación independiente de su origen. En la documentación revisada no se
  encontró una firma integral publicada. La licencia del código del descargador
  no reemplaza los términos aplicables al corpus. Se debe conservar la versión,
  fecha, origen y un manifiesto SHA-256 local del snapshot validado; ese
  manifiesto detecta alteraciones posteriores, no acredita por sí solo el
  origen. El proyecto aún no descarga ni incorpora el corpus y no instaló el
  descargador.
- HIBP queda como candidato técnico, no como aprobación jurídica ni fuente
  productiva adoptada. La frecuencia de actualización, responsable, antigüedad
  máxima admisible, proceso de aprobación de snapshots y revisión jurídica
  antes de producción siguen pendientes. No se ha verificado el tamaño ni la
  actualidad de ningún snapshot local. Referencias: [API y descarga offline de
  Pwned Passwords](https://haveibeenpwned.com/API/v3), [términos de uso de
  HIBP](https://haveibeenpwned.com/termsofuse) y [verificación e índice del
  descargador oficial](https://github.com/HaveIBeenPwned/PwnedPasswordsDownloader/blob/main/README.md).
- Política técnica de entrada confirmada para A04: conservar el mínimo de 12
  puntos de código ya aprobado y limitar la entrada a 1024 puntos de código
  Unicode después de normalizar a NFC. Aceptar Unicode y espacios; no recortar,
  truncar ni cambiar mayúsculas. Rechazar secuencias UTF-16 malformadas. Usar
  los mismos bytes UTF-8 NFC para la comparación de comprometidas y el hash en
  registro, login, cambio y recuperación; borrar el buffer devuelto por el
  llamador al terminar. Para acotar el costo previo a NFC, rechazar entradas
  superiores a 4096 unidades UTF-16; luego, tras NFC, limitar a 1024 puntos de
  código (hasta 4096 bytes UTF-8). El máximo permite más que los 64 caracteres
  que NIST recomienda admitir; no es una afirmación de conformidad NIST ni
  altera el segundo factor por correo. NIST
  recomienda NFC para Unicode y contabilizar cada punto de código como un
  carácter. `apps/backend/src/password-input.ts` implementa esta preparación;
  aún no se conecta a flujos de identidad. Referencia: [NIST SP 800-63B-4,
  passwords](https://pages.nist.gov/800-63-4/sp800-63b.html#passwordver).
- NIST recomienda al menos 15 caracteres cuando la contraseña es factor único;
  el diseño aprobado del proyecto permite 12 y usa correo como segundo paso,
  que NIST no considera autenticador fuera de banda. No afirmar conformidad
  NIST ni AAL2; evaluar el riesgo y la política antes de producción.

### Evidencia acotada posterior — API asíncrona Argon2id

Node.js v24.22.3 documenta `crypto.argon2` asíncrona en `node:crypto`; el módulo
está marcado Stability 2 (Stable), la API está disponible desde v24.7.0 y
recomienda sales aleatorias de al menos 16 bytes. El prototipo aislado en
`docs/operacion/A04-PASSWORD-HASH-PROTOTYPE-EVIDENCIA.md` coincide con el vector
RFC 9106 §5.3 y confirma sales independientes. Esto verifica el runtime
candidato, no fija parámetros de producción ni autoriza flujos. `engines` del
workspace se acotó a `>=24.22.3 <25` en el corte del helper PHC; ese es el mínimo
comprobado por CI y Docker. Persisten sin resolver la adopción del perfil en
producción, la medición de concurrencia y ARM64, y el detector de contraseñas
comprometidas.

### Evaluación de OpenSSL para Argon2id

La documentación de OpenSSL 3.5 describe `EVP_KDF-ARGON2`, incluida la variante
Argon2id conforme a RFC 9106; registra que la funcionalidad se añadió en OpenSSL
3.2. El runtime local comprobado es Node.js v24.22.3 con OpenSSL 3.5.9 y dispone
de la API asíncrona `node:crypto.argon2`, estable desde Node 24.7.0. El prototipo
RFC y el helper PHC ya ejercitan esa API. En el entorno no hay un ejecutable
`openssl` independiente instalado, pero no es necesario para usar la API Node.

Decisión técnica acotada: conservar la API asíncrona de Node para el helper
existente; no añadir CLI, binding nativo ni dependencia directa a OpenSSL. La
integración separada duplicaría la frontera de runtime sin aportar una
capacidad necesaria en este camino y exigiría fijar/validar otro artefacto y su
compatibilidad Linux ARM64. Esta conclusión no aprueba el perfil Argon2 de
producción ni los flujos de identidad; reabrirla solo si la API Node deja de ser
compatible con los objetivos medidos. Referencia primaria: [OpenSSL 3.5
`EVP_KDF-ARGON2`](https://docs.openssl.org/3.5/man7/EVP_KDF-ARGON2/).

### Perfil PHC interno — decisión técnica acotada

El helper de `apps/backend/src/password-hash.ts` usa el formato PHC Argon2id
canónico `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<tag>`: sal aleatoria de 16
bytes, tag de 32 bytes, Base64 estándar sin padding y parámetros estrictamente
fijos al leer. El verificador rechaza formato/parámetros desconocidos antes de
derivar y compara tags con `timingSafeEqual`; no acepta costos suministrados por
un hash almacenado. PHC conserva el algoritmo, versión, parámetros, sal y tag
necesarios para identificar y verificar el hash.

Esto selecciona la representación y el perfil **candidato** del helper, no los
parámetros finales de producción: rendimiento, límite/concurrencia, carga y
ARM64 siguen sin medirse en los entornos objetivo. El workspace exige Node
`>=24.22.3 <25`, coherente con el runtime fijado en CI y Docker que expone la API
asíncrona estable usada aquí. No existen rutas de identidad ni hashes de usuarios
persistidos; el helper no aplica mínimo, máximo, NFC ni detector de comprometidas.
Los flujos deben fallar cerrados si el detector está ausente/falla, limitar la
entrada antes de llamar al KDF y limitar concurrencia. Una versión futura de
parámetros deberá añadir explícitamente un perfil de lectura compatible y una
política de rehash/reset antes de cambiar el actual.

Evidencia y límites en `docs/operacion/A04-PASSWORD-HASH-PROTOTYPE-EVIDENCIA.md`.
Referencias: [PHC Strings](https://c2sp.org/phc-strings), [OWASP Password
Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
y [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html).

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
- Representar refresh como secreto opaco aleatorio de 32 bytes CSPRNG codificado
  en Base64URL canónico; persistir solo su SHA-256 y mantener estado/hash anterior
  suficiente para detectar reutilización y revocar la familia al rotar. La
  selección se apoya en OWASP para verificadores rápidos de tokens aleatorios y
  en RFC 9700 para rotación con detección de replay. `apps/backend/src/refresh-token.ts`
  implementa solo generación/digest/verificación constante; aún no decide ni
  implementa formato de access token, tablas, rotación transaccional o rutas.
  Referencias: [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
  [RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14).
- Cambio o recuperación de contraseña revoca todas las sesiones y sus familias
  de forma atómica con el cambio; exigir de nuevo LOGIN completo. No añadir
  vencimiento por inactividad ni extender plazos offline.
- Mantener deshabilitada la recuperación excepcional sin correo ni códigos
  mientras falten protocolo, operadores, evidencias, canales y controles.

La evaluación del riesgo del segundo paso por correo concluye que los controles
aprobados no lo convierten en un factor independiente ni resistente al phishing;
no afirmar AAL2. Aceptación documentada del riesgo para producción pendiente en
`docs/operacion/A04-EMAIL-OTP-RISK-REVIEW.md`.

## Verificación y límites

AP101–AP108: expiración estricta, cinco errores, consumo único y carreras;
AP109–AP110: diez códigos y consumo concurrente; AP483–AP490: política de
contraseña, bloqueo por detector fallido y revocación atómica. Todos están NO
EJECUTADOS en A04. Añadir pruebas multiowner, anti-IDOR, refresh single-flight,
CSRF y revocación antes de habilitar acceso. Los resultados locales ficticios
no sustituyen revisión jurídica ni aceptación del riesgo del correo.

### Experimento transaccional aislado

En `aef57db909dcfd8af106769b98862653fa8ceb0c`,
`node experiments/a04-login-transaction-prototype.mjs` pasó nueve escenarios
en PostgreSQL 18.7 local con datos ficticios y una base vacía desechable. Incluyó
consumo único, expiración anterior/posterior, cuatro y cinco fallos, carreras
entre fallos o éxito, y aislamiento ficticio por actor y contexto. La igualdad
exacta al vencimiento se verificó como predicado SQL con instantes fijos, no
como prueba de temporización de una transacción real. El primer intento contra
un contenedor que aún se reiniciaba falló por conexión; tras esperar el arranque
final, el ensayo pasó. El contenedor y su base se retiraron después de cada intento.

La versión anterior del experimento recibía un booleano de coincidencia
ficticio: no generaba ni verificaba códigos y no gestionaba claves. Era un
ensayo, no código de aplicación ni migración. AP101–AP108 seguían sin ejecutar
de extremo a extremo; la política de entrada malformada y el contexto parcial
permanecen pendientes.

La versión `71c352adad80fd236500947a9ef941d6f8a658fa` añade una comprobación
de rollback y revalida el reloj en la actualización del contador. Los diez
escenarios pasaron en otra base ficticia desechable; las limitaciones anteriores
permanecen.

Fuentes: `docs/backend/CODIGO-CORREO-Y-RECUPERACION.md`,
`docs/backend/SESIONES-Y-REAUTENTICACION.md`, `docs/gobierno/tareas/A04.md`,
[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
y [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html),
[Node crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback)
y [RFC 9106 §5.3](https://www.rfc-editor.org/rfc/rfc9106.html#section-5.3).

## Decisión técnica acotada — primitivo de código LOGIN

Para el helper interno de LOGIN, usar `crypto.randomInt` sobre el alfabeto
confirmado de 32 símbolos, y HMAC-SHA-256 con una clave de servidor de al menos
32 bytes. El digest incluye una etiqueta de dominio, el UUID del desafío y el
código; verificar compara digests de longitud fija con `timingSafeEqual`. No
normalizar entradas: formato distinto de ocho caracteres A–Z/2–9 se rechaza.
La clave nunca forma parte del digest almacenado ni del contrato del cliente.

Esta decisión cubre generación y comparación del secreto del desafío; no define
quién aprovisiona, rota, versiona o revoca la clave. La persistencia del desafío,
el endpoint, la sesión parcial/completa, correo y reenvíos siguen fuera de este
corte. No declarar AP121–AP123 ni AP101–AP108 PASS E2E. Evidencia local en
`docs/operacion/A04-LOGIN-PRIMITIVE-EVIDENCIA.md`.

### Ensayo transaccional con el digest

En el commit `96d759cb5a031e2f3b9ca9c5d1dab05d18cd2f81`, el ensayo PostgreSQL
usa `generateLoginCode`, almacena solo el digest de prueba y verifica el HMAC
dentro de la transacción serializada. Los 10 escenarios sintéticos pasan; la
frontera exacta de expiración sigue comprobada como predicado SQL con instantes
fijos, no como temporización real. Esto mejora evidencia de AP101–AP108 en el
componente aislado, pero aún no prueba sesiones, rutas, correo ni identidad
autenticada. Node muestra un aviso no fatal de tipo de módulo al importar el
`.ts` desde el script de prueba; la ejecución está documentada en la ficha de
evidencia.
