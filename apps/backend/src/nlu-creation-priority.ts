import { z } from "zod";

const priorities = {
  baja: "LOW",
  normal: "NORMAL",
  alta: "HIGH",
  urgente: "URGENT",
} as const;
const suffix = /\s+con\s+prioridad\s+(baja|normal|alta|urgente)\.?$/diu;
const quoted = /"[^"\r\n]*"|«[^»\r\n]*»|“[^”\r\n]*”/gu;
const claimed = /(?:^|[^\p{L}\p{N}_])prioridad(?![\p{L}\p{N}_])/iu;
const predictionSchema = z.strictObject({
  intent: z.literal("CREATE_EVENT"),
  entities: z.array(z.unknown()).max(38),
});
const prioritySpan = z.strictObject({
  label: z.literal("PRIORITY"),
  value: z.string(),
  start: z.int(),
  end: z.int(),
});
export const prioritySetting = z
  .enum(["LOW", "NORMAL", "HIGH", "URGENT"])
  .optional();

export function priorityConflict(text: string, controls: unknown) {
  const level = suffix.exec(text)?.[1];
  const setting = z.object({ priority: prioritySetting }).safeParse(controls);
  return (
    !!level &&
    setting.success &&
    !!setting.data.priority &&
    priorities[level.toLowerCase() as keyof typeof priorities] !==
      setting.data.priority
  );
}

/** Parse only an explicit final modifier. Preserve the original start of
 * every other span. A control may corroborate a spoken level, never replace it. */
export function creationPriority(
  text: string,
  prediction: unknown,
  selected: z.infer<typeof prioritySetting>,
) {
  const unquoted = text.replace(quoted, (value) => " ".repeat(value.length));
  if (!claimed.test(unquoted))
    return { text, prediction, priority: selected ?? ("NORMAL" as const) };
  const match = suffix.exec(text);
  if (!match?.indices?.[1] || claimed.test(unquoted.slice(0, match.index)))
    return null;
  const priority =
    priorities[match[1].toLowerCase() as keyof typeof priorities];
  if (!priority || (selected && selected !== priority)) return null;
  const parsed = predictionSchema.safeParse(prediction);
  if (!parsed.success) return null;
  const entities = parsed.data.entities.slice();
  const span = prioritySpan.safeParse(entities.pop());
  const [start, end] = match.indices[1];
  if (
    !span.success ||
    span.data.value !== match[1] ||
    span.data.start !== Array.from(text.slice(0, start)).length ||
    span.data.end !== Array.from(text.slice(0, end)).length
  )
    return null;
  return {
    text: text.slice(0, match.index),
    prediction: { intent: parsed.data.intent, entities },
    priority,
  };
}
