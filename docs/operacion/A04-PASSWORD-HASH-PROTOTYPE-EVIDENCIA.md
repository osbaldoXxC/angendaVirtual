# A04 — evidencia de prototipo Argon2id

Estado: **PARTIAL**, prueba aislada; no implementa ni habilita autenticación.

## Helper interno PHC

- Base: `develop` en `027f9845e41ce7b8e4abd1164a39788e5a9075aa`.
- Código: commit `f215afd9c2fe2e56c5e9f06b6343b9677a6a7099` en `codex/a04-password-hash-phc`.
- Entorno: Windows x64 con Node.js `v24.22.3` empaquetado por Codex; sin dependencias nuevas.
- Perfil candidato exacto: Argon2id v19, `m=19456`, `t=2`, `p=1`, sal de 16 bytes, tag de 32 bytes.
- PHC usa Base64 estándar canónico sin padding. El verificador acepta solo el perfil actual y usa comparación de tiempo constante; los perfiles desconocidos y las cadenas no canónicas fallan antes del KDF.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`: **PASS**, 10 pruebas.
- `pnpm test:coverage`: **PASS**, V8 por ejecución: statements 94.36%, branches 91.42%, functions 92.85%, lines 95.58%. El helper alcanza 96% statements, 91.66% branches, 100% functions y 97.87% líneas.
- `pnpm test:integration`: **PASS**, 13 pruebas tras migraciones en PostgreSQL 18.7 desechable, fijado por digest y puerto loopback; `prisma generate`: **PASS**. Contenedor retirado.
- `pnpm audit --audit-level high`: **PASS**, sin vulnerabilidades conocidas.

## Ejecución reproducible

- Base: `develop` en `0a17dc2d2bb47db88817ceb5990f0be2da9d255b`.
- Código de experimento: commit `4579e4f196f0e470b5dba2d557250c634cd5909f`.
- Rama local de trabajo: `codex/a04-password-hash-prototype`.
- Entorno: Windows x64; Node.js `v24.22.3` empaquetado con Codex; no se instaló runtime ni dependencia.
- Comando: `node experiments/a04-password-hash-prototype.mjs` usando ese runtime.
- Vector: Argon2id v1.3, RFC 9106 §5.3; `memory=32 KiB`, `passes=3`, `parallelism=4`, salida 32 bytes, con secret y associated data del vector.
- Resultado: vector RFC **PASS**; dos hashes sintéticos con sales aleatorias independientes de 16 bytes **PASS**. No se imprimen ni persisten contraseña, sales o tags.
- Para la prueba sintética adicional se usaron los parámetros candidatos del ADR: Argon2id, 19 MiB, 2 pasadas, 1 lane, tag de 32 bytes.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`: **PASS**; 6 pruebas unitarias.
- `pnpm test:coverage`: **PASS**, reporte V8 por separado: statements 90.47%, branches 90.9%, functions 83.33%, lines 90.47%.
- `pnpm test:integration` y `pnpm test:integration:coverage`: **PASS**, 13 pruebas; PostgreSQL 18.7 fijado por digest, base desechable, credenciales efímeras y puerto loopback. Migraciones `prisma migrate deploy` aplicadas; `prisma generate` PASS. Contenedores retirados.
- `pnpm audit --audit-level high`: **PASS**, sin vulnerabilidades conocidas.
- G05 cobertura global: **PARTIAL / NO APROBADO**. Los reportes unitarios y de integración fueron separados; la integración informa 4.76% statements, 0% branches, 16.66% functions y 4.76% lines. No existe agregación compatible y verificada de los reportes, por lo que no se promedian ni se declara el gate global.

La API `crypto.argon2` asíncrona forma parte de `node:crypto`; Node.js v24.22.3 documenta el módulo con Stability 2 (Stable), la API añadida en v24.7.0 y recomienda nonce aleatorio de al menos 16 bytes.

## Alcance y pendientes

El prototipo de RFC no consume credenciales ni integra persistencia. El helper PHC continúa desconectado de registro, LOGIN, cambio, recuperación, sesiones y revocación; el nuevo `password-input.ts` tampoco se consume desde flujos. No hay detector de contraseñas comprometidas ni límite de concurrencia o medición de carga, latencia objetivo y ARM64. AP483–AP490 permanecen **NO EJECUTADOS como flujos completos** y A04 sigue parcial.

### Revisión documental de fuente local — 2026-12-04

- Fuente candidata: HIBP Pwned Passwords permite descargar el corpus SHA-1 o
  NTLM y consultarlo offline. Sus términos vigentes permiten uso legal,
  incluidos productos comerciales, y no exigen atribución para Pwned Passwords.
- Privacidad: no se eligió la API de rangos; durante alta/cambio no se enviará
  la contraseña ni un derivado. El diseño candidato calcula SHA-1 solo en
  memoria y consulta un snapshot local. Ningún corpus fue descargado.
- Integridad: el descargador oficial comprueba por HTTPS cada respuesta contra
  `Content-MD5`, y actualiza rangos mediante ETag. La documentación consultada
  no acredita una firma integral independiente del corpus. Un manifiesto SHA-256
  local fijaría el snapshot y detectaría cambios posteriores, pero no demostraría
  por sí solo la autenticidad original.
- Sin instalación del descargador ni transferencia del corpus en esta
  actividad. Fuente HIBP queda como candidata técnica, no como fuente productiva
  aceptada. Siguen pendientes fijar origen/release, verificación y aprobación de
  snapshot, política de actualización y antigüedad admisible, responsable,
  capacidad local y revisión jurídica antes de producción.
- Referencias primarias: [API y corpus offline](https://haveibeenpwned.com/API/v3),
  [términos de uso](https://haveibeenpwned.com/termsofuse), [descargador oficial
  y verificación de rangos](https://github.com/HaveIBeenPwned/PwnedPasswordsDownloader/blob/main/README.md).

### Evaluación de OpenSSL — 2026-12-04

- OpenSSL 3.5 documenta `EVP_KDF-ARGON2` para Argon2id/RFC 9106 y registra su
  incorporación desde OpenSSL 3.2.
- En esta máquina, Node.js `v24.22.3` informa OpenSSL `3.5.9` vía
  `process.versions`; el ejecutable `openssl` no está instalado. El helper usa
  la API asíncrona incorporada de Node, no el CLI.
- Resultado: **no integrar OpenSSL por separado**. La API `node:crypto.argon2`
  ya cubre el uso del helper sin añadir otro runtime o binding. Esta revisión
  documental no prueba compilaciones ni rendimiento ARM64, ni aprueba
  parámetros de producción.
- Verificación: `node -p "JSON.stringify({node: process.version, openssl: process.versions.openssl, platform: process.platform, arch: process.arch})"` en Node de Codex — PASS; `openssl version -a` — NO EJECUTADO (comando no instalado).
- Referencia primaria: [OpenSSL 3.5 `EVP_KDF-ARGON2`](https://docs.openssl.org/3.5/man7/EVP_KDF-ARGON2/).

### Política de entrada de contraseña — 2026-12-04

- Decisión derivada de NIST SP 800-63B-4: mínimo vigente de 12 puntos de código;
  máximo explícito de 1024 puntos de código tras NFC. Aceptar hasta 4096
  unidades UTF-16 antes de NFC para acotar el trabajo de normalización. Permitir
  Unicode y espacios. No recortar, truncar ni cambiar mayúsculas. Rechazar
  surrogate malformado para evitar codificación UTF-8 ambigua.
- `apps/backend/src/password-input.ts` normaliza antes de contar puntos de
  código y produce los bytes UTF-8 que el llamador usará tanto para detector
  local como para Argon2id. El llamador debe borrar el `Buffer`; no se aplica
  esta función aún a rutas porque no existen flujos de identidad.
- Pruebas sintéticas `tests/password-input.test.ts`: mínimo, mínimo excedido,
  tope excedido, espacios exactos, emoji como puntos de código, NFC y Unicode
  malformado. Primer ensayo detectó y corrigió un bug al revisar surrogate alto
  final; segundo ensayo `pnpm test` **PASS**, 5 archivos / 16 pruebas totales
  (6 del helper de entrada).
- `pnpm test:coverage` **PASS**; el archivo `password-input.ts` registra 100% en
  statements (25/25), branches (22/22), functions (2/2) y lines (23/23) en el
  reporte `coverage/coverage-summary.json`. El reporte es V8 de unit tests y no
  equivale a cobertura global G05: integración y el resto de módulos quedan
  separados o aún no existen.
- Regresión/calidad: `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y Prettier
  dirigido a la documentación — **PASS**; `git diff --check` — **PASS**. No se
  modificaron dependencias ni persistencia, por lo que no se ejecutaron pruebas
  PostgreSQL.
- AP483 y AP484 tienen cobertura unitaria de longitud, pero siguen como casos de
  flujo completos NO EJECUTADOS; la política unitaria no simula registro ni
  segundo factor. AP485 tiene cobertura unitaria para preservar espacios, sin
  aceptar el flujo completo. AP486 y AP487 siguen NO EJECUTADOS: falta
  fuente/corpus y servicio de identidad.
- Referencia: [NIST SP 800-63B-4, Password Verifiers](https://pages.nist.gov/800-63-4/sp800-63b.html#passwordver).

### Primitiva opaca de refresh — 2026-12-04

- `apps/backend/src/refresh-token.ts` genera secretos refresh con 32 bytes de
  `node:crypto.randomBytes`, Base64URL canónico, digest SHA-256 para persistencia
  y verificación con comparación de tiempo constante. Los buffers locales se
  limpian; el texto plano existe solo como valor que el futuro emisor entregará
  al cliente. No hay tabla, rotación transaccional, detección de replay completa
  ni access token implementados.
- `tests/refresh-token.test.ts`: entropía/forma, digest unidireccional,
  verificación correcta/incorrecta y rechazo de tokens inválidos.
- Resultados locales: `pnpm test` **PASS**, 6 archivos/19 pruebas; `pnpm
  test:coverage` **PASS**, el helper tiene 100% en statements (30/30), branches
  (12/12), functions (4/4) y lines (29/29) según `coverage/coverage-summary.json`.
  `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, Prettier dirigido y
  `git diff --check`: **PASS**. Es cobertura unitaria V8, no aprueba G05 global.
- AP475–AP478 siguen **NO EJECUTADOS** como flujos completos: no hay sesión,
  expiración ni rotación transaccional en esta primitiva.
- Referencias primarias: [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
  recomienda tokens de sesión aleatorios con al menos 128 bits y permite
  almacenar el SHA-256 del verificador; [RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14)
  describe rotación y detección de reutilización para clientes públicos.

Pendientes funcionales restantes: snapshot y controles de integridad/actualización del detector privado de contraseñas comprometidas; límites de concurrencia y medición del perfil candidato; aplicar la política de entrada a los flujos; gestión de perfiles futuros; integración de identidad; evaluación del riesgo del segundo paso por correo antes de producción. AP483–AP490 permanecen **NO EJECUTADOS como flujos completos**; A04 sigue **PARTIAL**. No hay usuarios ni hashes previos que migrar.

### Primitiva de consulta local HIBP — prototipo

- `apps/backend/src/pwned-passwords.ts` calcula SHA-1 sobre los bytes UTF-8 ya
  preparados, obtiene el prefijo SHA-1 de 5 caracteres en mayúsculas y pide el
  rango a un lector inyectado. Busca el sufijo localmente; no contiene cliente
  HTTP ni transmite contraseña o hash.
- El lector es un contrato: solo podrá leer un snapshot local cuya integridad
  se haya validado contra un manifiesto aprobado. Fallos del lector o rangos
  vacíos/malformados producen error (fail closed), nunca “no comprometida”.
  El llamador conserva la responsabilidad de borrar el buffer de contraseña.
- La forma de directorio se comprobó en el código oficial actual del
  descargador: prefijo hexadecimal mayúsculo de cinco caracteres y archivo
  `<prefijo>.txt`. Esta evidencia no instala ni ejecuta el descargador.
- `tests/pwned-passwords.test.ts` usa únicamente contraseñas/rangos sintéticos:
  coincidencia, ausencia, prefijo en mayúsculas, fuente fallida, filas
  inválidas, entrada vacía y límite de bytes. Es evidencia unitaria de la
  primitiva; AP487 no queda aprobado como flujo completo.
- Código y pruebas: commit `a599fc8d01a611d9377dafcf241f2fa6b651b908` en
  `feature/a04-local-pwned-check`, basado en `develop` `2cd9364d19a141fb9e57c53f0a5695d3daad2d9b`.
- Verificación local con Node.js 24.22.3 / pnpm 11.25.0: `pnpm exec vitest
  run tests/pwned-passwords.test.ts` **PASS** (4 pruebas); `pnpm test:coverage`
  **PASS** (7 archivos/23 pruebas); `pnpm typecheck`, `pnpm lint` y
  `pnpm format:check` **PASS**. Cobertura V8 del nuevo módulo: 100% en
  sentencias (27/27), ramas (17/17), funciones (2/2) y líneas (25/25).
- El reporte unitario total dio 97.38% sentencias, 96.51% ramas, 95.45%
  funciones y 97.93% líneas. No es evidencia de G05 global: hay módulos sin
  cobertura y no existe aún agregación verificada con integración/E2E.
- Sin corpus, manifiesto, lector de filesystem, política de actualización o
  revisión jurídica aprobados. El detector sigue sin integrarse a identidad;
  AP486/AP487 siguen **NO EJECUTADOS como flujos completos**, registro/cambio/
  recuperación permanecen bloqueados ante falta del detector operacional.

Referencias primarias: [Node.js v24.22.3 `crypto.argon2`](https://nodejs.org/download/release/v24.22.3/docs/api/crypto.html#cryptoargon2algorithm-parameters-callback), [PHC Strings](https://c2sp.org/phc-strings), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) y [RFC 9106 §5.3](https://www.rfc-editor.org/rfc/rfc9106.html#section-5.3).

### Composición de credencial interna — 2026-12-04

- Commit `e285c9bd122d67c77f6a22143e13c835f1a37b95`, rama `codex/a04-password-credential`, basada en `develop` `fe9a8e4032f4872eb3a47d4ee5e7e008ebf6f675`.
- `apps/backend/src/password-credential.ts` compone la política de entrada NFC, la búsqueda local mediante `VerifiedSha1RangeReader` inyectado y `hashPasswordBytes`. Solo devuelve PHC si la entrada pasa la política y no aparece comprometida; fallo, dato local inválido o coincidencia rechazan la operación. El buffer UTF-8 se limpia en `finally` tras hash, coincidencia o error.
- `tests/password-credential.test.ts`: 3 pruebas unitarias con frases ficticias y rangos sintéticos: hash del caso válido, rechazo por contraseña comprometida o lector indisponible, y rechazo de longitud antes de consultar el lector. No se descargó corpus ni se usó red.
- Verificación en Windows, Node `24.22.3`, pnpm `11.25.0`, Prisma `7.10.1` y PostgreSQL `18.7` efímero con digest fijado: cinco migraciones y generación Prisma **PASS**; `pnpm test:coverage:all` **PASS** (20 archivos / 72 pruebas); `pnpm typecheck`, `pnpm lint` y `pnpm format:check` **PASS**. El contenedor temporal se retiró.
- En esa corrida V8, 15 fuentes: sentencias 96.97% (321/331), ramas 93.58% (175/187), funciones 100% (42/42), líneas 98.01% (297/303). La agregación V8/Istanbul con fixtures requerida por G05 todavía no está verificada; G05 permanece PARTIAL.
- Alcance: evidencia de componente para AP483–AP487, no de registro/cambio/recuperación integrados, segundo factor, autenticación HTTP ni uso de snapshot aprobado. Fuente, integridad, licencia, actualización y frescura del snapshot, límites de concurrencia Argon2, mediciones objetivo y aceptación del riesgo OTP siguen bloqueando los flujos y el cierre de A04.
