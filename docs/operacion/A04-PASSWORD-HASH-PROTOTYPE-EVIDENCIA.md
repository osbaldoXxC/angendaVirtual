# A04 — evidencia de prototipo Argon2id

Estado: **PARTIAL**, prueba aislada; no implementa ni habilita autenticación.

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

Este experimento no consume credenciales de usuario ni integra persistencia. No fija una política final de contraseña, normalización o longitud máxima; no serializa PHC, no lee ni valida parámetros almacenados, no compara contraseñas, no limita concurrencia y no mide carga, latencia de objetivo ni ARM64. No prueba registro, cambio, recuperación, revocación ni bloqueo por contraseña comprometida. AP483–AP490 permanecen **NO EJECUTADOS** y A04 sigue parcial.

Bloqueos funcionales conservados: fuente, licencia, integridad y actualización del detector privado de contraseñas comprometidas; formato y transición del hash persistido; política de contraseña y evaluación del riesgo del segundo paso por correo antes de producción.

Referencias primarias: [Node.js v24.22.3 `crypto.argon2`](https://nodejs.org/download/release/v24.22.3/docs/api/crypto.html#cryptoargon2algorithm-parameters-callback) y [RFC 9106 §5.3](https://www.rfc-editor.org/rfc/rfc9106.html#section-5.3).
