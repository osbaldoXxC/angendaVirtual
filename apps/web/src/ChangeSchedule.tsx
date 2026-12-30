import type { Locale } from "./messages";
type Schedule = { startsAt?: unknown; endsAt?: unknown; timeZone?: unknown };
function describe(value: Schedule, locale: Locale) {
  const { startsAt, endsAt, timeZone } = value;
  if (typeof startsAt !== "string" || typeof timeZone !== "string") return "—";
  try {
    const formatter = new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    });
    const start = formatter.format(new Date(startsAt));
    const end =
      typeof endsAt === "string"
        ? formatter.format(new Date(endsAt))
        : locale === "es-MX"
          ? "Sin hora de fin"
          : "No end time";
    return start + " – " + end + " (" + timeZone.replaceAll("_", " ") + ")";
  } catch {
    return "—";
  }
}
export function ChangeSchedule({
  locale,
  current,
  proposed,
}: {
  locale: Locale;
  current: Schedule;
  proposed: unknown;
}) {
  if (!proposed || typeof proposed !== "object") return null;
  const es = locale === "es-MX";
  return (
    <div className="team-change">
      <strong>{es ? "Horario" : "Schedule"}</strong>
      <p>
        {es ? "Actual" : "Current"}: {describe(current, locale)}
      </p>
      <p>
        {es ? "Propuesto" : "Proposed"}: {describe(proposed, locale)}
      </p>
      <p>
        {es
          ? "Si apruebas el cambio de horario, se cancelarán los avisos pendientes y los responsables deberán confirmar de nuevo. No se puede aprobar si coincide con otra cita."
          : "Changing the schedule cancels pending reminders and requires new acknowledgments. A conflicting appointment prevents approval."}
      </p>
    </div>
  );
}
