# ADR-A04 — códigos de recuperación

Estado: decisión técnica para el primitivo local; los flujos de alta, entrega,
LOGIN de recuperación y reautenticación siguen sin implementar.

## Decisión

- Emitir exactamente 10 códigos por conjunto. Cada código usa 24 bytes de
  `node:crypto.randomBytes` codificados en Base64URL canónico (192 bits); no
  normalizar mayúsculas, espacios ni caracteres de entrada.
- Entregar el texto una sola vez al llamador para su presentación segura; nunca
  persistirlo, incluirlo en logs ni devolverlo desde una operación de consulta.
- Persistir SHA-256 hexadecimal del código. La entropía excede el mínimo de
  64 bits de NIST SP 800-63B-4 para códigos guardados; por ser secreto aleatorio
  de alta entropía, un hash rápido aprobado permite búsqueda/verificación sin
  debilitarlo como ocurriría con una contraseña humana.
- El consumo bloquea la fila candidata y marca su uso en la transacción del
  caller; un segundo consumo falla. El caller debe completar aparte el flujo de
  identidad y de segundo factor y no puede crear una sesión por este primitivo.
- La sustitución bloquea la fila de usuario, revoca el conjunto anterior e
  inserta 10 códigos nuevos en una misma transacción. El caller debe exigir
  reautenticación reciente antes de invocarla y entregar los nuevos códigos una
  sola vez por un canal seguro.

## Límites

Este ADR no elige política de intentos/cuotas, TTL ni canal de entrega, prueba
de identidad excepcional, tiempo/propósito del comprobante de reautenticación,
notificación al usuario ni ruta HTTP. Esos puntos siguen pendientes; no habilitar
registro, recuperación o regeneración desde clientes hasta que exista su flujo
completo y se prueben carreras, abuso y privacidad. No declara conformidad formal
con NIST.

## Referencia

[NIST SP 800-63B-4, §4.2, Saved Recovery Codes](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/#saved-recovery-codes)
