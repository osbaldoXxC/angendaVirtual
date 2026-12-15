import { z } from "zod";
import { creationPriority, prioritySetting } from "./nlu-creation-priority.js";
import {
  clearDictatedTitle,
  dictatedField as field,
} from "./nlu-dictated-creation.js";
import {
  explicitDate,
  explicitDatePattern as date,
  futureDayPattern as future,
  relativeDate,
  shiftCivilDay,
} from "./nlu-explicit-date.js";

const labels = [
  "EVENT_TITLE",
  "DATE",
  "END_DATE",
  "EVENT_TYPE",
  "AVAILABILITY",
  "REASON",
  "LOCATION",
  "MODALITY",
  "ADDRESS",
] as const;
const mention = z.strictObject({
  label: z.enum(labels),
  value: z.string().min(1).max(512),
  start: z.int().nonnegative(),
  end: z.int().positive(),
});
const candidate = z.strictObject({
  intent: z.literal("CREATE_EVENT"),
  entities: z.array(mention).min(6).max(labels.length),
});
const settings = z.strictObject({
  timeZone: z.string().min(1).max(255).optional(),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  priority: prioritySetting,
});
const modes = {
  presencial: "IN_PERSON",
  virtual: "VIRTUAL",
  telefónica: "PHONE",
  telefonica: "PHONE",
} as const;
const quoted =
  /«(?<angle>[^«»"“”;\r\n]+)»|"(?<straight>[^«»"“”;\r\n]+)"|“(?<curly>[^«»"“”;\r\n]+)”/u
    .source;
const header = String.raw`^(?:por\s+favor,?\s+)?(?:crea|agenda|ag[eé]ndame|programa|reserva)\s+(?:una\s+cita\s+titulada\s+)?(?:${quoted}|(?<bare>${field}))\s+`;
const single = String.raw`(?:el\s+(?<explicit>${date})|(?<relative>${future}))\s+(?<noTime>sin\s+hora)`;
const full = String.raw`(?:el\s+(?<day>${date})|del\s+(?<first>${date})\s+al\s+(?<last>${date})\s+inclusive)\s+(?<allDay>todo\s+el\s+d[ií]a)(?:\s+(?<busy>ocupado|libre))?`;
const details = String.raw`\s+para\s+(?<reason>${field})\s+en\s+(?<place>${field})\s+modalidad\s+(?<mode>virtual|telef[oó]nica|presencial)(?:\s+direcci[oó]n\s+(?<address>${field}))?\.?$`;
const grammar = new RegExp(
  header + "(?:" + single + "|" + full + ")" + details,
  "diu",
);
const unclear =
  /(?:^|\s)(?:sin|con|entre|tambi[eé]n|despu[eé]s|pero|salvo|excepto|pendiente|por\s+definir|ocupado|libre)(?=\s|$)/iu;

/** Rebuild the civil date and every span from the host text. A time zone is
 * used only to resolve a relative day and never persisted as an instant. */
export function checkedCivilFields(
  text: string,
  prediction: unknown,
  controls: unknown,
  reference: Date,
) {
  if (
    typeof text !== "string" ||
    text.length > 1024 ||
    Array.from(text).length > 512 ||
    /[\r\n\0]/u.test(text)
  )
    return null;
  const selected = settings.safeParse(controls);
  if (!selected.success) return null;
  const input = creationPriority(text, prediction, selected.data.priority);
  if (!input) return null;
  text = input.text;
  const match = grammar.exec(text);
  if (!match?.indices?.groups || !match.groups) return null;
  const parsed = candidate.safeParse(input.prediction);
  if (!parsed.success) return null;
  const slots = new Map(parsed.data.entities.map((e) => [e.label, e]));
  if (slots.size !== parsed.data.entities.length) return null;
  const values = match.groups;
  if (values.bare && !clearDictatedTitle(values.bare)) return null;
  const titleIndex = values.angle
    ? "angle"
    : values.straight
      ? "straight"
      : values.curly
        ? "curly"
        : "bare";
  const dateIndex = values.explicit
    ? "explicit"
    : values.relative
      ? "relative"
      : values.day
        ? "day"
        : "first";
  const indices = [
    titleIndex,
    dateIndex,
    "last",
    values.noTime ? "noTime" : "allDay",
    "busy",
    "reason",
    "place",
    "mode",
    "address",
  ];
  for (const [i, label] of labels.entries()) {
    const entity = slots.get(label),
      range = match.indices.groups[indices[i]];
    if (!entity && !range) continue;
    if (
      !entity ||
      !range ||
      entity.value.trim() !== entity.value ||
      text.slice(...range) !== entity.value ||
      Array.from(text.slice(0, range[0])).length !== entity.start ||
      Array.from(text.slice(0, range[1])).length !== entity.end
    )
      return null;
  }
  const { reason, place, mode, address } = values;
  const modality = modes[mode.toLowerCase() as keyof typeof modes];
  if (
    !modality ||
    (modality === "IN_PERSON") !== !!address ||
    [reason, place, address].some((v) => v && unclear.test(v))
  )
    return null;
  const { visibility, timeZone } = selected.data;
  const { priority } = input;
  const startDate = values.relative
    ? timeZone
      ? relativeDate(values.relative, timeZone, reference)
      : null
    : explicitDate(values[dateIndex]);
  if (!startDate) return null;
  const common = {
    title: values[titleIndex],
    reason,
    place,
    modality,
    ...(address ? { address } : {}),
    visibility,
    priority,
    startDate,
  };
  if (values.noTime) return { ...common, type: "DATE_ONLY" as const };
  const through = values.last ? explicitDate(values.last) : startDate;
  const endDate =
    through && through >= startDate ? shiftCivilDay(through, 1) : null;
  if (!endDate) return null;
  return {
    ...common,
    type: "ALL_DAY" as const,
    endDate,
    busy: values.busy?.toLowerCase() !== "libre",
  };
}
