# A04 — evaluación del riesgo de código por correo

Fecha: 2026-12-04
Estado: **evaluación documentada; aceptación de producto/seguridad pendiente**.

## Alcance

Evalúa el segundo paso por correo aprobado para el MVP. No implementa emisión,
no cambia el requisito de producto, no aprueba datos reales ni declara AAL2,
conformidad NIST o resistencia al phishing.

## Evidencia y amenazas

NIST SP 800-63B-4 prohíbe usar correo electrónico como autenticador fuera de
banda: el buzón puede abrirse solo con contraseña y los mensajes pueden
interceptarse en tránsito o en servidores intermedios y desviarse mediante
ataques de redirección/DNS. NIST también señala que la introducción manual de
códigos no es resistente al phishing. El correo puede servir para confirmar una
dirección o para recuperación; esos casos no equivalen a autenticar la sesión.

Consecuencia para este proyecto: quien controle la contraseña de la cuenta y el
buzón registrado podría completar ambos pasos; phishing, reutilización de
credenciales, reglas de reenvío y compromiso del proveedor de correo siguen
siendo riesgos de toma de cuenta. El código separado mejora el control del
flujo, pero no constituye un factor independiente demostrable ni corrige la
compromisión del buzón.

## Controles aprobados que reducen abuso

- Propósitos LOGIN y APPROVAL separados; código de un solo uso asociado al
  desafío y al contexto servidor, TTL y cuotas por desafío/cuenta; reenvío rota
  el código sin reiniciar intentos.
- Errores de entrega o validación fallida no conceden acceso; sin bypass de
  soporte, NLU o sesión parcial.
- No devolver ni registrar códigos; Resend y su clave se restringen al backend.
- Cambio de correo exige el código del correo anterior y verificación del nuevo;
  recuperación excepcional permanece deshabilitada sin protocolo aprobado.

Estos controles reducen replay, fuerza bruta y confusión de propósito. No
neutralizan phishing, compromiso de buzón ni los riesgos de la infraestructura
de correo y recuperación.

## Conclusión y gate

El segundo paso por correo se conserva como requisito funcional aprobado para el
MVP, con la limitación explícita de que no demuestra MFA independiente, AAL2 ni
resistencia al phishing. **La autenticación real/producción queda bloqueada**
hasta que el responsable de producto/seguridad acepte documentadamente este
riesgo residual para los canales reales y apruebe el plan de recuperación y
respuesta a incidentes, o determine otra alternativa mediante una decisión de
producto. TOTP/passkeys no se adoptan en esta evaluación.

No se inventa severidad numérica, probabilidad ni aceptación de riesgo. La
revisión debe considerar el proveedor y dominio reales, la seguridad de los
buzones objetivo, recuperación/cambio de correo, soporte y el mecanismo de
notificación ante incidentes antes de datos reales. Referencia normativa:
[NIST SP 800-63B-4, sec. 3.1.3](https://pages.nist.gov/800-63-4/sp800-63b.html#outofband).

## Trazabilidad

- AP71–AP74 y AP86: **NO EJECUTADOS** como flujos; las reglas de código solo
  están documentadas y los helpers existentes no se conectan a rutas.
- G06/G07: esta evaluación documental no sustituye pruebas de seguridad,
  privacidad, revisión legal ni aceptación del riesgo antes de producción.
- Responsable, evidencia de aceptación, proveedor/dominio real y pruebas de
  abuso/recuperación: pendientes.
