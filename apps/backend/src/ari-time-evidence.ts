import { createHash } from "node:crypto";

type Period = "am" | "pm";
export type AriTimeSnapshot = {
  date: string;
  hour: number;
  minute: number;
  period: Period;
  timeZone: string;
  start: string;
  end: string | null;
  duration: number | null;
  otherHash: string;
};
/** Accept only server-validated timed creation views. Free text is never retained. */
export function ariTimeSnapshot(value: unknown): AriTimeSnapshot | undefined {
  if (
    !value ||
    typeof value !== "object" ||
    !("startsAt" in value) ||
    !("timeZone" in value)
  )
    return;
  const fields = value as Record<string, unknown>;
  const start = fields.startsAt,
    zone = fields.timeZone,
    end = fields.endsAt;
  if (
    typeof start !== "string" ||
    typeof zone !== "string" ||
    (end !== undefined && typeof end !== "string")
  )
    return;
  const match =
    /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d):\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.exec(
      start,
    );
  const startMs = Date.parse(start),
    endMs = typeof end === "string" ? Date.parse(end) : null;
  if (
    !match ||
    !Number.isFinite(startMs) ||
    (endMs !== null && (!Number.isFinite(endMs) || endMs <= startMs))
  )
    return;
  const hours = Number(match[2]);
  if (hours > 23) return;
  const { startsAt: _start, endsAt: _end, ...other } = fields;
  return {
    date: match[1],
    hour: hours % 12 || 12,
    minute: Number(match[3]),
    period: hours < 12 ? "am" : "pm",
    timeZone: zone,
    start,
    end: typeof end === "string" ? end : null,
    duration: endMs === null ? null : endMs - startMs,
    otherHash: createHash("sha256").update(JSON.stringify(other)).digest("hex"),
  };
}
export function sameAriCorrection(
  before: AriTimeSnapshot,
  after: AriTimeSnapshot,
  corrected: Period,
): boolean {
  return (
    before.date === after.date &&
    before.hour === after.hour &&
    before.minute === after.minute &&
    before.timeZone === after.timeZone &&
    before.duration === after.duration &&
    before.otherHash === after.otherHash &&
    before.period !== corrected &&
    after.period === corrected
  );
}

/** Only a single, explicit period question can be personalized. */
export function ambiguousAriHour(
  text: string,
  questions: readonly string[],
): number | undefined {
  if (
    questions.length !== 1 ||
    !(
      /^¿?(?:es|sería)\s+(?:por|de)\s+la\s+mañana\s+o\s+(?:por|de)\s+la\s+tarde\?$/iu.test(
        questions[0].trim(),
      ) ||
      questions[0].trim() ===
        "¿A qué hora empieza? Indica la mañana o la tarde, o usa HH:MM en 24 horas."
    )
  )
    return;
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
  const matches = [
    ...text.matchAll(
      /\ba\s+las?\s+(una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|1[0-2]|[1-9])\b(?![:\d]|\s+y\s+(?:cuarto|media)|\s+(?:de|por)\s+la\s+(?:mañana|tarde|noche))/giu,
    ),
  ];
  if (matches.length !== 1) return;
  const value = matches[0][1].toLocaleLowerCase("es-MX");
  const hour = /^\d+$/.test(value) ? Number(value) : words.indexOf(value) + 1;
  return hour === 12 ? undefined : hour;
}
