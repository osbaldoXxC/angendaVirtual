import { z } from "zod";
import { explicitDate, explicitDatePattern, relativeDate } from "./nlu-explicit-date.js";

const labels = ["EVENT_TITLE", "DATE", "TIME", "END_TIME", "REASON", "LOCATION", "MODALITY", "ADDRESS"] as const;
const mention = z.strictObject({
  label: z.enum(labels), value: z.string().min(1).max(512),
  start: z.number().int().nonnegative(), end: z.number().int().positive(),
});
const candidate = z.strictObject({
  intent: z.literal("CREATE_EVENT"), entities: z.array(mention).min(6).max(labels.length),
});

// Only independent backend controls may supply these choices. There is no
// inference of sharing, owner, identifiers or a DST fold from natural language.
const choices = z.strictObject({
  timeZone: z.string().min(1).max(255),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  selectedEndOffset: z.string().regex(/^[+-]\d{2}:[0-5]\d$/).optional(),
  selectedOffset: z.string().regex(/^[+-]\d{2}:[0-5]\d$/).optional(),
});

const grammarSource = /^(?:crea|agenda|programa)\s+(?:una\s+cita\s+(?:titulada\s+)?)?(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)\s+el\s+(\d{4}-\d\d-\d\d)\s+(a\s+las|de)\s+([01]\d:[0-5]\d|2[0-3]:[0-5]\d)(?:\s+(?:hasta\s+las|a)\s+([01]\d:[0-5]\d|2[0-3]:[0-5]\d))?,\s*(?:motivo\s*:\s*|para\s+)([^,;\r\n]+),\s*(?:lugar\s*:\s*|en\s+)([^,;\r\n]+)(?:,\s*modalidad\s*:\s*(presencial|virtual|telefónica))?(?:,\s*dirección\s*:\s*([^,;\r\n]+))?$/u.source;
const grammar = new RegExp(grammarSource.replace(String.raw`\s+el\s+(\d{4}-\d\d-\d\d)`,
  String.raw`\s+(?:el\s+)?(${explicitDatePattern}|hoy|ma[ñn]ana|pasado\s+ma[ñn]ana)`),"diu");
const modality = { presencial: "IN_PERSON", virtual: "VIRTUAL", telefónica: "PHONE" } as const;

function localInstant(local: string, zone: string, selected?: string): string | null {
  if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return null;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
  } catch { return null; }
  const wall = Date.parse(local + "Z");
  if (!Number.isFinite(wall)) return null;
  // Enumerate minute offsets supported by the appointment wire format.
  // A gap has zero matches and a fold requires an explicit choice.
  const hits: string[] = [];
  for (let minutes = -840; minutes <= 840; minutes++) {
    const offset = (minutes < 0 ? "-" : "+") + String(Math.floor(Math.abs(minutes) / 60)).padStart(2,"0")
      + ":" + String(Math.abs(minutes) % 60).padStart(2,"0");
    if (selected && offset !== selected) continue;
    const parts = Object.fromEntries(formatter.formatToParts(wall - minutes * 60000).map(p => [p.type,p.value]));
    if (parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute + ":" + parts.second === local) {
      hits.push(local + offset);
      if (hits.length > 1) return null;
    }
  }
  return hits[0] ?? null;
}

/** Check every literal against the host's original text, including Unicode offsets.
 * Unknown forms go back for clarification. The returned fields confer no authority. */
export function checkedCreationFields(text: string, prediction: unknown, controls: unknown, clock?:()=>Date) {
  if (typeof text !== "string" || text.length > 1024 || Array.from(text).length > 512 || /[\r\n]/.test(text)) return null;
  const match = grammar.exec(text);
  const parsed = candidate.safeParse(prediction);
  const selected = choices.safeParse(controls);
  if (!match?.indices || !parsed.success || !selected.success) return null;
  const { timeZone, priority, visibility, selectedOffset, selectedEndOffset } = selected.data;
  if (!match[7] && (match[5].toLowerCase()==="de" || selectedEndOffset)) return null;
  const indices = [match[1] ? 1 : match[2] ? 2 : 3, 4, 6, 7, 8, 9, 10, 11];
  const slots = new Map(parsed.data.entities.map(e => [e.label,e]));
  if (slots.size !== parsed.data.entities.length) return null;
  for (const [i,label] of labels.entries()) {
    const entity = slots.get(label);
    const range = match.indices[indices[i]];
    if (!range && !entity && ["ADDRESS","MODALITY","END_TIME"].includes(label)) continue;
    if (!range || !entity || entity.value.trim() !== entity.value ||
        text.slice(...range) !== entity.value ||
        Array.from(text.slice(0,range[0])).length !== entity.start ||
        Array.from(text.slice(0,range[1])).length !== entity.end) return null;
  }
  const kind = modality[(match[10] ?? "presencial").toLowerCase() as keyof typeof modality];
  if (!kind || (kind === "IN_PERSON") !== Boolean(match[11])) return null;
  const isRelative=/^(?:hoy|ma[ñn]ana|pasado\s+ma[ñn]ana)$/iu.test(match[4]);
  const hasArticle=/\bel\s+$/iu.test(text.slice(0,match.indices[4]![0]));
  if (isRelative===hasArticle) return null;
  let day:string|null;
  try { day=isRelative && clock ? relativeDate(match[4],timeZone,clock()) : isRelative ? null : explicitDate(match[4]); }
  catch { return null; }
  if (!day) return null;
  const startsAt = localInstant(day+"T"+match[6]+":00",timeZone,selectedOffset);
  if (!startsAt) return null;
  const endsAt = match[7] ? localInstant(day+"T"+match[7]+":00",timeZone,selectedEndOffset) : null;
  if (match[7] && (!endsAt || match[7] <= match[6] || Date.parse(endsAt) <= Date.parse(startsAt))) return null;
  return { title: match[1] ?? match[2] ?? match[3], reason: match[8], place: match[9], modality: kind,
    ...(match[11] ? { address: match[11] } : {}), startsAt, ...(endsAt ? { endsAt } : {}),
    timeZone, visibility, priority };
}
