import { z } from "zod";
import { civilDate } from "./civil-temporal.js";

const occurrence = z.strictObject({
  id: z.uuid().transform((value) => value.toLowerCase()),
  ordinal: z.number().int().min(0).max(2147483647),
  version: z.number().int().positive().max(2147483646),
  startDate: civilDate,
  completedAt: z.date().nullable(),
  cancelledAt: z.date().nullable(),
  deletedAt: z.date().nullable(),
});
const scope = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("ONE"),
    ordinal: z.number().int().min(0).max(2147483647),
  }),
  z.strictObject({
    kind: z.literal("FROM"),
    ordinal: z.number().int().min(0).max(2147483647),
  }),
  z.strictObject({ kind: z.literal("ALL") }),
]);

/**
 * Plan only already-materialized occurrences supplied by a trusted caller.
 * This is not a series mutation, does not expand an infinite rule and grants
 * no permission. A future transaction must lock the series and complete
 * occurrence set, revalidate authority, versions, effective range, RPO,
 * categories and reminders, and commit all applicable changes atomically.
 * Civil dates lack an effective zone; dates not future in every possible zone
 * are preserved. Completed items are always preserved, even if future-dated.
 * Other terminal states fail closed until their series semantics are decided.
 */
export function planMaterializedCivilSeriesChanges(input: unknown, now: Date) {
  const parsed = z
    .strictObject({ scope, occurrences: z.array(occurrence) })
    .safeParse(input);
  if (
    !parsed.success ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  )
    return { status: "invalid" as const };
  const maximumLocal = new Date(now.getTime() + 14 * 60 * 60_000);
  if (!Number.isFinite(maximumLocal.getTime()))
    return { status: "invalid" as const };
  const maxDate = maximumLocal.toISOString().slice(0, 10),
    items = parsed.data.occurrences;
  const ordinals = new Set<number>(),
    ids = new Set<string>();
  for (const item of items) {
    if (ordinals.has(item.ordinal) || ids.has(item.id))
      return { status: "invalid" as const };
    ordinals.add(item.ordinal);
    ids.add(item.id);
  }
  const selected = parsed.data.scope;
  if (selected.kind !== "ALL" && !ordinals.has(selected.ordinal))
    return { status: "invalid" as const };
  const affected: Array<{ id: string; ordinal: number; version: number }> = [];
  const preserved: Array<{ id: string; ordinal: number; version: number }> = [];
  for (const item of items) {
    if (
      (selected.kind === "ONE" && item.ordinal !== selected.ordinal) ||
      (selected.kind === "FROM" && item.ordinal < selected.ordinal)
    )
      continue;
    const ref = { id: item.id, ordinal: item.ordinal, version: item.version };
    if (item.completedAt !== null || item.startDate <= maxDate) {
      preserved.push(ref);
      continue;
    }
    if (item.cancelledAt !== null || item.deletedAt !== null)
      return { status: "unavailable" as const };
    affected.push(ref);
  }
  affected.sort((a, b) => a.ordinal - b.ordinal);
  preserved.sort((a, b) => a.ordinal - b.ordinal);
  return { status: "ready" as const, affected, preserved };
}
