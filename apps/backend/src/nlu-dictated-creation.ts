import {
  explicitDatePattern,
  futureDayPattern as relative,
} from "./nlu-explicit-date.js";
import { durationPattern } from "../../../packages/shared/src/spanish-duration.js";

// Reparse the user's original wording, never trust the model to resolve a clock.
const words = [
  "una",
  "dos",
  "tres",
  "cuatro",
  "cinco",
  "seis",
  "siete",
  "ocho",
  "nueve",
  "diez",
  "once",
  "doce",
];
const hour = "(?:" + words.join("|") + "|[1-9]|1[0-2])";
const fraction = String.raw`(?:\s+y\s+(?:cuarto|media)|\s+en\s+punto)?`;
const period = String.raw`(?:\s+de\s+la\s+(?:ma[ñn]ana|tarde|noche))?`;
const clock = "(?:[0-9]{2}:[0-9]{2}|" + hour + fraction + period + ")";
export const hourFields =
  "\\s+(a\\s+las?|de(?:\\s+las?)?)\\s+(" +
  clock +
  ")" +
  "(?:\\s+(?:hasta\\s+las?|a(?:\\s+las?)?)\\s+(" +
  clock +
  ")|\\s+durante\\s+" +
  durationPattern +
  ")?";
const word =
  "(?!(?:hoy|ayer|anteayer|pasado|ma[ñn]ana|dentro|hace|d[ií]as?|semanas?|durante|para|en|modalidad|direcci[oó]n|motivo|lugar|" +
  "crea|agenda|ag[eé]ndame|programa|reserva|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|" +
  "titulada|asigna|reasigna|comparte|completa|marca|aprueba|rechaza|confirma|restaura|" +
  "recu[eé]rdame|av[ií]same|repite|cada|prioridad|responsables?|privad[ao]|compartid[ao]|" +
  "asistente|delegad[oa]|propietario|titular|contacto|visibilidad|recurrente|repetir|" +
  "diariamente|semanalmente|mensualmente|anualmente|recordatorio|notifica|" +
  "no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|la\\s+una|las\\s+(?:cero|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci(?:s[eé]is|siete|ocho|nueve)|veinte|veinti(?:un[ao]|[uú]n|d[oó]s|tr[eé]s|cuatro)|[0-9]+)|corrige|corrijo|correcci[oó]n|sino|mejor|" +
  "borra|reprograma|modifica|anula|luego|adem[aá]s|tal|vez|duda)(?![\\p{L}\\p{N}_]))[a-záéíóúñü0-9]+";
const field = "(" + word + "(?:\\s+" + word + "){0,11})";
export const dictatedField = field;
const request = String.raw`^(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+(?:una\s+cita\s+titulada\s+)?`;
const quotedTitle =
  /(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)/u.source;
const when =
  String.raw`\s+(?:para\s+)?(?:el\s+(?=[0-9])|(?=${relative}))(${explicitDatePattern}|${relative})` +
  hourFields;
const header = request + field + when;
const purpose = "\\s+para\\s+" + field;
const place = "\\s+en\\s+" + field;
const details =
  "\\s+modalidad\\s+(presencial|virtual|telef[oó]nica)(?:\\s+direcci[oó]n\\s+" +
  field +
  ")?";
const naturalDetails = purpose + place + details + "\\.?$";
export const dictatedCreation = new RegExp(header + naturalDetails, "diu");
export const quotedDictatedCreation = new RegExp(
  request + quotedTitle + when + naturalDetails,
  "diu",
);
export const placeFirstCreation = new RegExp(
  header + place + purpose + details + "\\.?$",
  "diu",
);

const replyField = "(?:\\s+que\\s+faltaba)?\\s+es\\s+" + field;
export const answeredCreation = new RegExp(
  header +
    "(?:" +
    purpose +
    "|" +
    place +
    ")" +
    details +
    "\\.\\s+El\\s+(?:motivo" +
    replyField +
    "|lugar" +
    replyField +
    "(?:,\\s+direcci[oó]n\\s+" +
    field +
    ")?)\\.?$",
  "diu",
);
const ambiguousReply =
  /(?:^|\s)(?:con|sin|entre|y|tambi[eé]n|despu[eé]s|pero|salvo|excepto|presencial|virtual|telef[oó]nica|si|pendiente|por\s+definir)(?=\s|$)/iu;

export function answeredSlots(match: RegExpExecArray) {
  const [reason, place, , address, newReason, newPlace, newAddress] =
    match.slice(6);
  if (
    Boolean(reason) === Boolean(newReason) ||
    Boolean(place) === Boolean(newPlace) ||
    (address && newAddress) ||
    [newReason, newPlace, newAddress].some((v) => v && ambiguousReply.test(v))
  )
    return null;
  return [reason ? 6 : 10, place ? 7 : 11, 8, address ? 9 : 12];
}

const genericTitle =
  /^(?:(?:una?|la|el|mi)\s+)?(?:cita|reuni[oó]n|evento|actividad|turno|espacio)$/iu;
const unclearTitle =
  /(?:^|\s)(?:con|sin|entre|tambi[eé]n|despu[eé]s|calendario|recordatorio|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|horas?|minutos?|semanas?|d[ií]as?|presencial|virtual|telef[oó]nica|diaria|semanal|mensualmente|privado|compartido)(?=\s|$)|(?:^|\s)(?:el|la|a|de|y|por)$/iu;

export function clearDictatedTitle(title: string) {
  return (
    /\p{L}/u.test(title) &&
    !genericTitle.test(title) &&
    !unclearTitle.test(title)
  );
}

export function literalClock(literal: string): string | null {
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(literal)) return literal;
  const match =
    /^([a-z]+|[1-9]|1[0-2])(?: y (cuarto|media)| en punto)? de la (ma[ñn]ana|tarde|noche)$/u.exec(
      literal.toLowerCase().replace(/\s+/gu, " "),
    );
  if (!match) return null;
  const h = /^\d+$/.test(match[1])
    ? Number(match[1])
    : words.indexOf(match[1]) + 1;
  if (
    !h ||
    (match[3] === "noche" ? h !== 12 : match[3] !== "tarde" && h === 12)
  )
    return null;
  const hh = (h % 12) + (match[3] === "tarde" ? 12 : 0);
  return (
    String(hh).padStart(2, "0") +
    (match[2] === "media" ? ":30" : match[2] === "cuarto" ? ":15" : ":00")
  );
}
