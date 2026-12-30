import { useId } from "react";
import type { Locale } from "./messages";

const minute = 60_000;
const units = {
  minutes: minute,
  hours: minute * 60,
  days: minute * 1440,
  ms: 1,
};
type Unit = keyof typeof units | "mixed" | "off";
export type Slot = { value: string; unit: Unit; minutes: string };

export function validOffsets(values: unknown): values is number[] {
  return (
    Array.isArray(values) &&
    values.length <= 20 &&
    new Set(values).size === values.length &&
    values.every(
      (n) => Number.isSafeInteger(n) && n >= minute && n <= 365 * units.days,
    )
  );
}

function slot(ms: number): Slot {
  // Older clients allowed exact millisecond intervals. Preserve their precision.
  if (ms % minute !== 0) return { unit: "ms", value: String(ms), minutes: "" };
  if (ms > units.hours && ms % units.hours !== 0)
    return {
      unit: "mixed",
      value: String(Math.floor(ms / units.hours)),
      minutes: String((ms % units.hours) / minute),
    };
  const unit =
    ms % units.days === 0
      ? "days"
      : ms % units.hours === 0
        ? "hours"
        : "minutes";
  return { value: String(ms / units[unit]), unit, minutes: "" };
}

export function slotsFrom(values: number[]): Slot[] {
  const slots = values.map(slot);
  while (slots.length < 3) slots.push({ value: "", unit: "off", minutes: "" });
  return slots;
}

function offset({ unit, value, minutes }: Slot) {
  if (unit === "off") return 0;
  if (unit === "mixed") {
    if (!/^\d*$/.test(value) || !/^\d*$/.test(minutes) || Number(minutes) >= 60)
      return NaN;
    return Number(value) * units.hours + Number(minutes) * minute;
  }
  return /^\d+$/.test(value) ? Number(value) * units[unit] : NaN;
}

function changeUnit(s: Slot, unit: Unit): Slot {
  const original = offset(s);
  const empty = { unit, value: "", minutes: "" };
  if (unit === "off" || !Number.isSafeInteger(original) || original <= 0)
    return empty;
  if (unit === "mixed" && original % minute === 0)
    return {
      unit,
      value: String(Math.floor(original / units.hours)),
      minutes: String((original % units.hours) / minute),
    };
  if (unit === "minutes" && s.unit === "mixed")
    return { ...empty, value: String(original / minute) };
  return s.unit === "ms" ? empty : { ...empty, value: s.value };
}

export function slotOffsets(slots: Slot[]) {
  return slots.filter((s) => s.unit !== "off").map(offset);
}

export function ReminderSlots({
  locale,
  slots,
  onChange,
  disabled,
}: {
  locale: Locale;
  slots: Slot[];
  onChange(slots: Slot[]): void;
  disabled: boolean;
}) {
  const prefix = useId();
  const es = locale === "es-MX";
  const labels = es
    ? ["Primer recordatorio", "Segundo recordatorio", "Tercer recordatorio"]
    : ["First reminder", "Second reminder", "Third reminder"];
  const names = es
    ? {
        off: "Sin aviso",
        minutes: "Minutos",
        hours: "Horas",
        mixed: "Horas y minutos",
        days: "Días",
        ms: "Milisegundos",
      }
    : {
        off: "Off",
        minutes: "Minutes",
        hours: "Hours",
        mixed: "Hours and minutes",
        days: "Days",
        ms: "Milliseconds",
      };
  function field(s: Slot, i: number) {
    const id = prefix + i;
    const label = labels[i] ?? (es ? "Recordatorio " : "Reminder ") + (i + 1);
    function change(next: Slot) {
      onChange(slots.map((current, index) => (index === i ? next : current)));
    }
    function amount(unit: keyof typeof units, extra = false) {
      const mixed = s.unit === "mixed";
      const max = extra ? 59 : Math.floor((365 * units.days) / units[unit]);
      const value = extra ? s.minutes : s.value;
      const invalid =
        value !== "" &&
        (!/^\d+$/.test(value) ||
          Number(value) > max ||
          Number(value) < (mixed ? 0 : 1));
      return (
        <span className="av-reminder-amount">
          <input
            type="number"
            inputMode="numeric"
            step="1"
            min={mixed ? 0 : 1}
            max={max}
            aria-label={label + ", " + names[unit].toLowerCase()}
            aria-invalid={invalid || undefined}
            placeholder={mixed ? "0" : es ? "Cantidad" : "Amount"}
            value={value}
            disabled={disabled}
            onChange={(event) =>
              change({
                ...s,
                [extra ? "minutes" : "value"]: event.target.value,
              })
            }
          />
          {mixed && <span aria-hidden="true">{extra ? "min" : "h"}</span>}
        </span>
      );
    }
    return (
      <div className="av-reminder-slot" key={id}>
        <label htmlFor={id}>{label}</label>
        <div className="av-reminder-custom">
          <select
            id={id}
            disabled={disabled}
            value={s.unit}
            onChange={(event) =>
              change(changeUnit(s, event.target.value as Unit))
            }
          >
            {(Object.keys(names) as Unit[])
              .filter((u) => u !== "ms" || s.unit === "ms")
              .map((u) => (
                <option key={u} value={u}>
                  {names[u]}
                </option>
              ))}
          </select>
          {s.unit !== "off" && (
            <div className="av-reminder-quantities">
              {s.unit === "mixed" ? (
                <>
                  {amount("hours")}
                  {amount("minutes", true)}
                </>
              ) : (
                amount(s.unit)
              )}
            </div>
          )}
        </div>
        {s.unit === "mixed" && Number(s.minutes) >= 60 && (
          <small role="alert">
            {es ? "Usa de 0 a 59 minutos." : "Use 0 to 59 minutes."}
          </small>
        )}
      </div>
    );
  }
  return (
    <div className="av-reminder-slots">
      {slots.slice(0, 3).map(field)}
      {slots.length > 3 && (
        <details>
          <summary>
            {es ? "Otros avisos guardados" : "Other saved reminders"} (
            {slots.length - 3})
          </summary>
          {slots.slice(3).map((s, i) => field(s, i + 3))}
        </details>
      )}
    </div>
  );
}
