import { durationPattern } from "../../../packages/shared/src/spanish-duration.js";

const duration = new RegExp(
  String.raw`^\s+durante\s+(${durationPattern})(?=,|\s|$)`,
  "diu",
);
const amounts: Record<string, number> = {
  un: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  quince: 15,
  veinte: 20,
  treinta: 30,
  cuarenta: 40,
  "cuarenta y cinco": 45,
};
function amount(text: string) {
  return /^[0-9]+$/u.test(text) ? Number(text) : amounts[text];
}

export function durationAfterStart(text: string, start: number) {
  const match = duration.exec(text.slice(start));
  if (!match?.indices?.[1]) return null;
  const [a, b] = match.indices[1];
  const normalized = match[1].toLowerCase().replace(/\s+/gu, " ");
  const hours = /^(\S+) horas?(?: y (.+))?$/u.exec(normalized);
  let minutes: number;
  if (normalized === "media hora") minutes = 30;
  else if (normalized.endsWith("cuarto de hora")) minutes = 15;
  else if (hours) {
    const extra = hours[2];
    minutes =
      60 * amount(hours[1]) +
      (!extra
        ? 0
        : extra === "media"
          ? 30
          : extra === "cuarto"
            ? 15
            : amount(extra.replace(/ minutos$/u, "")));
  } else minutes = amount(normalized.replace(/ minutos?$/u, ""));
  if (!Number.isSafeInteger(minutes) || minutes <= 0) return null;
  return { minutes, range: [start + a, start + b] as const };
}

/** Elapsed minutes count real time even across a missing or repeated hour.
 * Reconstruct the local end and its offset from the zone at that instant. */
export function elapsedEnd(
  startsAt: string,
  minutes: number,
  zone: string,
): string | null {
  const instant = Date.parse(startsAt) + minutes * 60000;
  if (
    !Number.isSafeInteger(instant) ||
    !Number.isSafeInteger(minutes) ||
    minutes < 1
  )
    return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
    const part = (key: string) => parts.find((p) => p.type === key)?.value;
    const wall = `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}`;
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/u.test(wall)) return null;
    const offset = (Date.parse(wall + "Z") - instant) / 60000;
    if (!Number.isSafeInteger(offset) || Math.abs(offset) > 14 * 60)
      return null;
    const digits = (v: number) => String(v).padStart(2, "0");
    const result =
      wall +
      (offset < 0 ? "-" : "+") +
      digits(Math.floor(Math.abs(offset) / 60)) +
      ":" +
      digits(Math.abs(offset) % 60);
    return Date.parse(result) === instant ? result : null;
  } catch {
    return null;
  }
}
