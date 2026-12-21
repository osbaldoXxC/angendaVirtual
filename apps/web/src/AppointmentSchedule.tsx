import { useState } from "react";
import type { Locale } from "./messages";

export function AppointmentSchedule({
  locale,
  zone,
  resolve,
  change,
  chooseCivil,
}: {
  locale: Locale;
  zone: string;
  resolve: (wall: string, zone: string) => string;
  change: (start: string, end: string, zone: string) => void;
  chooseCivil?: (type: "DATE_ONLY" | "ALL_DAY", date: string) => void;
}) {
  const es = locale === "es-MX";
  const [day, setDay] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [problem, setProblem] = useState(false);
  function apply(date: string, start: string, end: string) {
    setDay(date);
    setFrom(start);
    setUntil(end);
    const tz = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const convert = (value: string) =>
      date && value ? resolve(date + "T" + value + ":00", tz) : "";
    const a = convert(start),
      b = convert(end);
    setProblem(Boolean(date && ((start && !a) || (end && !b))));
    change(a, b, tz);
  }
  return (
    <div className="av-schedule">
      {chooseCivil && (
        <div
          role="group"
          aria-label={es ? "Tipo de cita" : "Appointment type"}
          className="av-kinds"
        >
          <button type="button" disabled aria-pressed="true">
            {es ? "Con horario" : "Timed"}
          </button>
          <button type="button" onClick={() => chooseCivil("DATE_ONLY", day)}>
            {es ? "Solo fecha" : "Date only"}
          </button>
          <button type="button" onClick={() => chooseCivil("ALL_DAY", day)}>
            {es ? "Todo el día" : "All day"}
          </button>
        </div>
      )}
      <div className="av-clock-fields">
        <label>
          {es ? "Fecha" : "Date"}
          <input
            type="date"
            value={day}
            onChange={(e) => apply(e.target.value, from, until)}
          />
        </label>
        <label>
          {es ? "Hora de inicio" : "Start time"}
          <input
            type="time"
            value={from}
            onChange={(e) => apply(day, e.target.value, until)}
          />
        </label>
        <label>
          {es ? "Hora de fin (opcional)" : "End time (optional)"}
          <input
            type="time"
            value={until}
            onChange={(e) => apply(day, from, e.target.value)}
          />
        </label>
      </div>
      {problem && (
        <p role="alert">
          {es
            ? "Hora inexistente o ambigua. Verifica la zona y escribe el desplazamiento exacto en los campos de abajo."
            : "Invalid or ambiguous local time. Verify the zone and enter the precise offset below."}
        </p>
      )}
    </div>
  );
}
