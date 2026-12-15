export type RecurrenceReference = {
  seriesId: string;
  ordinal: number;
  nominalDate: string;
  sourceRevision: number;
};
export function validRecurrenceReference(
  value: unknown,
): value is RecurrenceReference | null {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.seriesId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      item.seriesId,
    ) &&
    Number.isInteger(item.ordinal) &&
    (item.ordinal as number) >= 0 &&
    typeof item.nominalDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(item.nominalDate) &&
    Number.isInteger(item.sourceRevision) &&
    (item.sourceRevision as number) > 0
  );
}
