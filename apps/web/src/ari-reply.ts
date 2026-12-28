// Only public conversational templates may reach local speech. Dynamic agenda
// fields and time announcements have separate consent checks.
const publicLines = new Set([
  "¿A qué cita o propuesta te refieres?",
  "¿A qué cita te refieres?",
  "¿A qué comentario te refieres?",
  "¿A qué hora comienza?",
  "¿A qué hora empieza la cita?",
  "¿A qué hora empieza?",
  "¿A qué hora quieres ir?",
  "¿A qué hora termina la cita?",
  "¿A qué hora y en qué fecha termina la cita?",
  "¿A qué responsable te refieres?",
  "¿A qué solicitud de cambio te refieres?",
  "¿Con cuánta anticipación quieres el recordatorio?",
  "¿Confirmas esta propuesta?",
  "¿Cuál de las dos fechas finales corresponde?",
  "¿Cuál debo usar?",
  "¿Cuál es el lugar?",
  "¿Cuál es el motivo de la cita?",
  "¿Cuál es el motivo?",
  "¿Cuál es el título de la cita?",
  "¿Cuál es el último día del evento?",
  "¿Cuál es la dirección de la cita presencial?",
  "¿Cuál es la duración de la cita?",
  "¿Cuál es la fecha válida con año completo?",
  "¿Cuál es la hora final posterior al inicio?",
  "¿Cuál es la modalidad de la cita?",
  "¿Cuánto tiempo dura la cita?",
  "¿Cómo será la cita?",
  "¿Dónde será la cita?",
  "¿Dónde será?",
  "¿El cambio afecta solo esta ocurrencia, esta y las futuras, o toda la serie?",
  "¿El recordatorio es general o para una cita?",
  "¿Es correcta y no tiene incertidumbres?",
  "¿Hasta qué fecha abarca la cita de día completo?",
  "¿La cita es presencial o a distancia?",
  "¿La cita es presencial, virtual o telefónica?",
  "¿La cita lleva horario o solo fechas?",
  "¿La cita tiene hora, es sin hora o dura todo el día?",
  "¿La cita tiene horario, solo fecha o dura todo el día?",
  "¿Puedes aclarar el intervalo?",
  "¿Puedes aclarar las fechas de inicio y fin de la cita?",
  "¿Puedes aclarar si deseas realizar o descartar la acción?",
  "¿Puedes aclarar tu solicitud?",
  "¿Puedes confirmar la fecha y la zona horaria?",
  "¿Puedes confirmar la fecha, la hora y la zona?",
  "¿Puedes indicar una fecha final válida?",
  "¿Puedes indicar una sola actividad y su horario?",
  "¿Puedes indicar una sola cita y cuándo será?",
  "¿Puedes precisar a qué dato te refieres?",
  "¿Puedes precisar a qué te refieres?",
  "¿Puedes precisar ese dato?",
  "¿Puedes proporcionar el dato faltante?",
  "¿Puedes revisar la duración?",
  "¿Puedes separar claramente las instrucciones?",
  "¿Puedes separar el título entre comillas de los demás datos de la cita?",
  "¿Puedes separar o precisar tu solicitud?",
  "¿Quieres un evento de todo el día con varias fechas?",
  "¿Qué cambio deseas hacer?",
  "¿Qué comentario deseas agregar o modificar?",
  "¿Qué deseas hacer con tu agenda?",
  "¿Qué deseas hacer?",
  "¿Qué día termina la cita?",
  "¿Qué fecha o rango corresponde?",
  "¿Qué información deseas proporcionar?",
  "¿Qué otra hora prefieres?",
  "¿Qué visibilidad deseas?",
  "¿Se incluye el último día del intervalo?",
  "¿Se incluye la fecha final?",
  "¿En qué lugar?",
  "¿Para qué es la cita?",
  "¿En qué dirección será?",
  "¿Por la mañana o por la noche?",
  "¿Por la mañana o por la tarde?",
  "¿Puedes precisar tu solicitud?",
  "¿Cuál es el título exacto de la cita que quieres marcar como realizada?",
  "Solo puedo ayudarte con tu agenda.",
  "No tengo autorización para realizar esa acción y no fui desarrollado para esa función",
  "Divide el mensaje en grupos de hasta cinco instrucciones.",
  "¡Hola! ¿Qué deseas hacer con tu agenda?",
  "Consulté tu agenda.",
  "I checked your calendar.",
  "Revisa cada propuesta por separado antes de confirmar.",
  "Actualicé el borrador. Revisa la fecha y la hora antes de confirmar.",
  "Preparé una propuesta. Revisa los datos antes de confirmarla.",
  "Review the proposal before confirming.",
  "¿Puedes repetir la instrucción completa?",
  "Could you repeat the full instruction?",
  "What time would you like to go?",
  "Where will you meet?",
  "What is the appointment for?",
  "How will you meet?",
  "What is the address?",
]);
export function publicReply(text: string) {
  return (
    text.length <= 2048 &&
    text.split("\n").every((line) => publicLines.has(line))
  );
}
export function callReply(
  message: string,
  questions: readonly string[],
  es: boolean,
) {
  const text = questions.join("\n");
  if (
    /^¡?hola(?: ari)?[!.¡]?$/iu.test(message.trim()) &&
    text === "¿Qué deseas hacer con tu agenda?"
  )
    return "¡Hola! " + text;
  if (publicReply(text)) return text;
  return es
    ? "¿Puedes repetir la instrucción completa?"
    : "Could you repeat the full instruction?";
}
