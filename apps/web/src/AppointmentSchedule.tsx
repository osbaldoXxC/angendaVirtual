import type { Locale } from "./messages";

export type LocalSchedule = {
  day: string;
  from: string;
  until: string;
  endDay: string;
};
export function AppointmentSchedule({
  locale,
  value,
  change,
  chooseCivil,
  removeEnd,
}: {
  locale: Locale;
  value: LocalSchedule;
  change: (value: LocalSchedule) => void;
  chooseCivil?: (type: "DATE_ONLY" | "ALL_DAY") => void;
  removeEnd: boolean;
}) {
  const es = locale === "es-MX";
  const { day, endDay, from, until } = value;
  return (
    <div>
      {chooseCivil && (
        <div
          role="group"
          aria-label={es ? "Tipo de cita" : "Appointment type"}
          className="av-kinds"
        >
          <button type="button" disabled aria-pressed="true">
            {es ? "Con hora" : "Timed"}
          </button>
          <button type="button" onClick={() => chooseCivil("DATE_ONLY")}>
            {es ? "Solo fecha" : "Date only"}
          </button>
          <button type="button" onClick={() => chooseCivil("ALL_DAY")}>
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
            onChange={(e) =>
              change({
                ...value,
                day: e.target.value,
                endDay: endDay === day ? "" : endDay,
              })
            }
          />
        </label>
        <label>
          {es ? "Hora de inicio" : "Start time"}
          <input
            type="time"
            step="any"
            value={from}
            onChange={(e) => change({ ...value, from: e.target.value })}
          />
        </label>
        <label>
          {es ? "Hora de fin (opcional)" : "End time (optional)"}
          <input
            type="time"
            step="any"
            disabled={removeEnd}
            value={removeEnd ? "" : until}
            onChange={(e) => change({ ...value, until: e.target.value })}
          />
        </label>
        {until && !removeEnd && (
          <label>
            {es ? "Fecha de fin" : "End date"}
            <input
              type="date"
              value={endDay || day}
              onChange={(e) => change({ ...value, endDay: e.target.value })}
            />
          </label>
        )}
      </div>
    </div>
  );
}
