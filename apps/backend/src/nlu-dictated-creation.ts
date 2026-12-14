// Reparse the user's original wording, never trust the model to resolve a clock.
const words = ["una","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce"];
const hour = "(?:" + words.join("|") + "|[1-9]|1[0-2])";
const fraction = String.raw`(?:\s+y\s+(?:cuarto|media))?`;
const period = String.raw`(?:\s+de\s+la\s+(?:ma[ñn]ana|tarde|noche))?`;
const clock = "(?:[0-9]{2}:[0-9]{2}|" + hour + fraction + period + ")";
export const hourFields = "\\s+(a\\s+las?|de(?:\\s+las?)?)\\s+(" + clock + ")" +
  "(?:\\s+(?:hasta\\s+las?|a(?:\\s+las?)?)\\s+(" + clock + "))?";
const word = "(?!(?:hoy|ayer|pasado|ma[ñn]ana|para|en|modalidad|direcci[oó]n|motivo|lugar|" +
  "crea|agenda|programa|cancela|elimina|cambia|mueve|consulta|env[ií]a|compra|" +
  "no|nunca|jam[aá]s|quiz[aá]s?|o|hasta|desde|las|corrige|corrijo|correcci[oó]n|sino|mejor|" +
  "borra|reprograma|modifica|anula|luego|adem[aá]s|tal|vez|duda)(?![\\p{L}\\p{N}_]))[a-záéíóúñü0-9]+";
const field = "(" + word + "(?:\\s+" + word + "){0,11})";
export const dictatedCreation = new RegExp(
  "^(?:crea|agenda|programa)\\s+una\\s+cita\\s+titulada\\s+" + field +
  "\\s+(hoy|ma[ñn]ana|pasado\\s+ma[ñn]ana)" + hourFields +
  "\\s+para\\s+" + field + "\\s+en\\s+" + field +
  "\\s+modalidad\\s+(presencial|virtual|telef[oó]nica)(?:\\s+direcci[oó]n\\s+" + field + ")?$", "diu");

export function literalClock(literal: string): string | null {
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(literal)) return literal;
  const match = /^([a-z]+|[1-9]|1[0-2])(?: y (cuarto|media))? de la (ma[ñn]ana|tarde|noche)$/u.exec(
    literal.toLowerCase().replace(/\s+/gu," "));
  if (!match) return null;
  const h = /^\d+$/.test(match[1]) ? Number(match[1]) : words.indexOf(match[1]) + 1;
  if (!h || (match[3] === "noche" ? h !== 12 : match[3] !== "tarde" && h === 12)) return null;
  const hh = h % 12 + (match[3] === "tarde" ? 12 : 0);
  return String(hh).padStart(2,"0") + (match[2] === "media" ? ":30" : match[2] === "cuarto" ? ":15" : ":00");
}
