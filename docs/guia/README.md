# Guía visual de Agenda Virtual

[Volver al proyecto](../../README.md) · [Agenda](#consultar-la-agenda) · [Nueva cita](#crear-una-cita) · [Equipo](#coordinar-cambios) · [Avisos](#consultar-avisos) · [Ari](#hablar-con-ari) · [Configuración](#ajustar-preferencias)

Este recorrido usa la interfaz web en español. Las capturas se tomaron en Microsoft Edge con datos ficticios, respuestas simuladas de la API y una pista de audio de prueba. Las opciones disponibles dependen de tu cuenta, tus permisos y los servicios habilitados.

## Iniciar sesión

Escribe tu correo y contraseña y pulsa **Iniciar sesión**. Si se solicita un código, completa la verificación en el mismo flujo. Usa **Crear cuenta** si todavía no tienes una o **¿Olvidaste tu contraseña?** para recuperar el acceso.

![Acceso con correo y contraseña, recuperación de cuenta y controles de idioma y tema](capturas/acceso.png)

## Consultar la agenda

En **Agenda**, selecciona una fecha en el calendario y cambia entre **Día**, **Semana** y **Mes**. Usa las flechas para desplazarte y **Hoy** para regresar a la fecha actual. **Agendas compartidas** muestra las agendas a las que tienes acceso.

![Vista de semana con citas de ejemplo y selector de fecha](capturas/agenda.png)

Selecciona una cita para revisar su horario, motivo, lugar y visibilidad. Abre las acciones disponibles en el detalle. Antes de compartirla, revisa quién podrá consultarla y qué datos contiene.

![Detalle de una cita privada con opciones para compartir, asignar responsables y consultar comentarios](capturas/detalle.png)

## Crear una cita

1. Selecciona **Nueva cita** y comprueba la agenda de destino.
2. Escribe el título y el motivo. Elige **Privada** o **Compartida**.
3. Selecciona **Con hora**, **Solo fecha** o **Todo el día**. Si tiene horario, comprueba la zona horaria y la fecha de fin.
4. Completa el lugar y la modalidad cuando corresponda. En **Más opciones** puedes revisar prioridad, categorías y personas.
5. Pulsa **Guardar** o **Crear cita**, según el tipo. Si aparece un conflicto, revisa el aviso antes de decidir cómo continuar.

![Formulario de una revisión de prototipos con hora de inicio y fin, modalidad y dirección](capturas/cita.png)

## Coordinar cambios

En **Equipo → Colaboradores** puedes gestionar vínculos. En **Solicitudes**, elige **Recibidas**, **Enviadas** o **Historial**. Abre **Ver detalle** para comparar la solicitud con la cita vigente y comprobar el vencimiento. Si se modificó la cita, vuelve a revisar la versión actual antes de tomar una decisión.

![Equipo con dos solicitudes recibidas pendientes de revisión](capturas/equipo.png)

## Consultar avisos

Abre **Avisos → Notificaciones** para revisar el buzón. Filtra por **Sin leer** y abre el aviso que te interesa. En **Recordatorios** puedes consultar los avisos programados. Para cambiar los valores predeterminados, entra en **Configuración → Recordatorios**.

![Buzón de notificaciones con una solicitud nueva y otra rechazada](capturas/avisos.png)

## Hablar con Ari

### Por escrito

En **Ari**, abre un chat y prueba con «Consulta mis citas de mañana». Para crear una cita, menciona el título, la fecha, la hora y el lugar. Si aparece **Propuesta sin confirmar**, comprueba los datos. Usa **Editar mensaje** para corregirlos, **Descartar** para abandonar la propuesta o **Confirmar cita** para solicitar el guardado.

![Ari propone una cita privada y espera a que la persona revise la fecha y el lugar](capturas/ari.png)

### Dictado o llamada

Pulsa el micrófono junto al cuadro de texto. Hay dos formas de usarlo.

- **Habilitar y grabar** permite dictar una instrucción y revisar la transcripción antes de enviarla.
- **Iniciar llamada con Ari** mantiene la escucha entre turnos. Acepta el permiso de micrófono cuando lo solicite el navegador.

![Opciones de privacidad de voz con botones separados para dictar e iniciar una llamada](capturas/voz.png)

Espera a que aparezca **Escuchando…**. Habla con naturalidad y haz una pausa al terminar. Puedes interrumpir la respuesta hablando de nuevo. Usa **Silenciar micrófono** para pausar la captura y **Finalizar llamada** para regresar al chat. Mantén la pestaña visible durante la llamada.

![Llamada activa con indicador de escucha, control de micrófono y botón para finalizar](capturas/llamada.png)

### Si algo falla

| Síntoma | Qué hacer |
| --- | --- |
| El navegador no abre el micrófono | Comprueba el permiso del sitio y el dispositivo de entrada. En desarrollo utiliza el origen seguro configurado. |
| La llamada no conecta | Si la sesión caducó y no se puede renovar, vuelve a iniciar sesión. Si aparece un error temporal, utiliza el botón de reintento disponible en el panel. |
| Se interrumpe el reconocimiento | Espera a que vuelva **Escuchando…** y repite la última frase. La aplicación no reenvía automáticamente una grabación fallida. |
| No ves el micrófono | Comprueba que la instancia tenga habilitados el asistente de texto y el servicio de voz. [Configuración técnica](../../README.md#desarrollo-local). |
| La propuesta tiene una fecha incorrecta | Corrige el mensaje indicando el día, mes, año y horario. Revisa la nueva propuesta antes de confirmar. |

## Ajustar preferencias

En **Configuración → General**, comprueba el idioma, el tema y la zona horaria. Si vas a viajar, verifica la zona indicada en cada cita. **Apariencia** reúne los ajustes de color y **Cuenta y seguridad** permite revisar las sesiones.

![Preferencias generales con idioma, tema y zona horaria](capturas/configuracion.png)

[Volver al README](../../README.md) · [Consultar las operaciones de la API](../backend/WEB-API.md)
