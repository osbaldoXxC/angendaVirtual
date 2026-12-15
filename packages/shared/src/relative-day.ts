// Literal recognition only. A browser preview cannot supply a calendar date.
const words = [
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
const singular = String.raw`(?:1\s+(?:d[ií]a|semana)|un\s+d[ií]a|una\s+semana)`;
const plural = String.raw`(?:[2-9]|[1-9][0-9]{1,3}|${words.join("|")})\s+(?:d[ií]as|semanas)`;
const quantity = String.raw`(?:${singular}|${plural})`;
export const futureDayPattern = String.raw`(?:hoy|ma[ñn]ana|pasado\s+ma[ñn]ana|(?:dentro\s+de|en)\s+${quantity})`;
export const queryDayPattern = String.raw`(?:${futureDayPattern}|ayer|anteayer|hace\s+${quantity})`;
const valid = new RegExp("^" + queryDayPattern + "$", "iu");
const fixed: Record<string, number> = {
  anteayer: -2,
  ayer: -1,
  hoy: 0,
  manana: 1,
  "pasado manana": 2,
};

export function relativeDayOffset(literal: string) {
  if (!valid.test(literal)) return null;
  const normalized = literal
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/ñ/gu, "n");
  if (Object.hasOwn(fixed, normalized)) return fixed[normalized];
  const [value, unit] = normalized.split(" ").slice(-2);
  const amount =
    value === "un" || value === "una"
      ? 1
      : /^\d+$/u.test(value)
        ? Number(value)
        : words.indexOf(value) + 2;
  return (
    amount *
    (unit.startsWith("semana") ? 7 : 1) *
    (normalized.startsWith("hace ") ? -1 : 1)
  );
}
