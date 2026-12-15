import {
  answeredCreation,
  answeredSlots,
  clearDictatedTitle,
  dictatedCreation,
  hourFields,
  literalClock,
  placeFirstCreation,
  quotedDictatedCreation,
} from "./nlu-dictated-creation.js";
import { z } from "zod";
import { creationPriority, prioritySetting } from "./nlu-creation-priority.js";
import { durationAfterStart, elapsedEnd } from "./nlu-duration.js";
import {
  explicitDate,
  explicitDatePattern,
  futureDayPattern,
  relativeDate,
} from "./nlu-explicit-date.js";

const labels = [
  "EVENT_TITLE",
  "DATE",
  "TIME",
  "END_TIME",
  "REASON",
  "LOCATION",
  "MODALITY",
  "ADDRESS",
  "DURATION",
] as const;
const mention = z.strictObject({
  label: z.enum(labels),
  value: z.string().min(1).max(512),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
});
const candidate = z.strictObject({
  intent: z.literal("CREATE_EVENT"),
  entities: z.array(mention).min(6).max(labels.length),
});

// Only the host supplies visibility, time zone and DST choices.
const choices = z.strictObject({
  timeZone: z.string().min(1).max(255),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  priority: prioritySetting,
  selectedEndOffset: z
    .string()
    .regex(/^[+-]\d{2}:[0-5]\d$/)
    .optional(),
  selectedOffset: z
    .string()
    .regex(/^[+-]\d{2}:[0-5]\d$/)
    .optional(),
});

const prefix =
  /^(?:crea|agenda|programa)\s+(?:una\s+cita\s+(?:titulada\s+)?)?(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)/u
    .source;
const details =
  /,\s*(?:motivo\s*:\s*|para\s+)([^,;\r\n]+),\s*(?:lugar\s*:\s*|en\s+)([^,;\r\n]+)(?:,\s*modalidad\s*:\s*(presencial|virtual|telefónica))?(?:,\s*dirección\s*:\s*([^,;\r\n]+))?$/u
    .source;
const grammar = new RegExp(
  prefix +
    String.raw`\s+(?:el\s+)?(${explicitDatePattern}|${futureDayPattern})` +
    hourFields +
    details,
  "diu",
);
const modality = {
  presencial: "IN_PERSON",
  virtual: "VIRTUAL",
  telefónica: "PHONE",
  telefonica: "PHONE",
} as const;

function localInstant(
  local: string,
  zone: string,
  selected?: string,
): string | null {
  if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return null;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
  const wall = Date.parse(local + "Z");
  if (!Number.isFinite(wall)) return null;
  // Enumerate minute offsets supported by the appointment wire format.
  // A gap has zero matches and a fold requires an explicit choice.
  const hits: string[] = [];
  for (let minutes = -840; minutes <= 840; minutes++) {
    const offset =
      (minutes < 0 ? "-" : "+") +
      String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0") +
      ":" +
      String(Math.abs(minutes) % 60).padStart(2, "0");
    if (selected && offset !== selected) continue;
    const parts = Object.fromEntries(
      formatter
        .formatToParts(wall - minutes * 60000)
        .map((p) => [p.type, p.value]),
    );
    if (
      parts.year +
        "-" +
        parts.month +
        "-" +
        parts.day +
        "T" +
        parts.hour +
        ":" +
        parts.minute +
        ":" +
        parts.second ===
      local
    ) {
      hits.push(local + offset);
      if (hits.length > 1) return null;
    }
  }
  return hits[0] ?? null;
}

/** Check every literal against the host's original text, including Unicode offsets.
 * Unknown forms go back for clarification. The returned fields confer no authority. */
export function checkedCreationFields(
  text: string,
  prediction: unknown,
  controls: unknown,
  clock?: () => Date,
) {
  if (
    typeof text !== "string" ||
    text.length > 1024 ||
    Array.from(text).length > 512 ||
    /[\r\n]/.test(text)
  )
    return null;
  const selected = choices.safeParse(controls);
  if (!selected.success) return null;
  const input = creationPriority(text, prediction, selected.data.priority);
  if (!input) return null;
  text = input.text;
  const quoted = grammar.exec(text) ?? quotedDictatedCreation.exec(text);
  const standard = quoted ?? dictatedCreation.exec(text);
  const ordered = standard ?? placeFirstCreation.exec(text);
  const match = ordered ?? answeredCreation.exec(text);
  const parsed = candidate.safeParse(input.prediction);
  if (!match?.indices || !parsed.success) return null;
  const { timeZone, visibility, selectedOffset, selectedEndOffset } =
    selected.data;
  const { priority } = input;
  const dayIndex = quoted ? 4 : 2;
  const titleIndex = !quoted || match[1] ? 1 : match[2] ? 2 : 3;
  if (!quoted && !clearDictatedTitle(match[titleIndex])) return null;
  const [date, connector, start, end] = match.slice(dayIndex);
  const startEnd = match.indices[dayIndex + 2]![1];
  const duration = durationAfterStart(text, startEnd);
  if (/^\s+durante\b/iu.test(text.slice(startEnd)) && !duration) return null;
  if (duration && (end || selectedEndOffset)) return null;
  const fields = ordered
    ? [
        dayIndex + (standard ? 4 : 5),
        dayIndex + (standard ? 5 : 4),
        dayIndex + 6,
        dayIndex + 7,
      ]
    : answeredSlots(match);
  if (!fields) return null;
  const [reasonIndex, placeIndex, modeIndex, addressIndex] = fields;
  const mode = match[modeIndex],
    address = match[addressIndex];
  const reason = match[reasonIndex],
    place = match[placeIndex];
  if (!end && (connector.toLowerCase().startsWith("de") || selectedEndOffset))
    return null;
  const indices = [titleIndex, dayIndex, dayIndex + 2, dayIndex + 3, ...fields];
  const slots = new Map(parsed.data.entities.map((e) => [e.label, e]));
  if (slots.size !== parsed.data.entities.length) return null;
  for (const [i, label] of labels.entries()) {
    const entity = slots.get(label);
    const range =
      label === "DURATION" ? duration?.range : match.indices[indices[i]];
    if (
      !range &&
      !entity &&
      ["ADDRESS", "MODALITY", "END_TIME", "DURATION"].includes(label)
    )
      continue;
    if (
      !range ||
      !entity ||
      entity.value.trim() !== entity.value ||
      text.slice(...range) !== entity.value ||
      Array.from(text.slice(0, range[0])).length !== entity.start ||
      Array.from(text.slice(0, range[1])).length !== entity.end
    )
      return null;
  }
  const kind =
    modality[(mode ?? "presencial").toLowerCase() as keyof typeof modality];
  if (!kind || (kind === "IN_PERSON") !== Boolean(address)) return null;
  const isRelative = !/^\d/u.test(date);
  const hasArticle = /\bel\s+$/iu.test(
    text.slice(0, match.indices[dayIndex]![0]),
  );
  if (quoted && isRelative === hasArticle) return null;
  let day: string | null;
  try {
    day =
      isRelative && clock
        ? relativeDate(date, timeZone, clock())
        : isRelative
          ? null
          : explicitDate(date);
  } catch {
    return null;
  }
  if (!day) return null;
  const startTime = literalClock(start);
  const endTime = end ? literalClock(end) : null;
  if (!startTime || (end && (!endTime || endTime <= startTime))) return null;
  const startsAt = localInstant(
    day + "T" + startTime + ":00",
    timeZone,
    selectedOffset,
  );
  if (!startsAt) return null;
  const endsAt = duration
    ? elapsedEnd(startsAt, duration.minutes, timeZone)
    : endTime
      ? localInstant(day + "T" + endTime + ":00", timeZone, selectedEndOffset)
      : null;
  if (
    (end || duration) &&
    (!endsAt || Date.parse(endsAt) <= Date.parse(startsAt))
  )
    return null;
  return {
    title: match[titleIndex],
    reason,
    place,
    modality: kind,
    ...(address ? { address } : {}),
    startsAt,
    ...(endsAt ? { endsAt } : {}),
    timeZone,
    visibility,
    priority,
  };
}
