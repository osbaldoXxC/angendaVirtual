import React, { useEffect, useState } from "react";

const labels = {
  "es-MX": { calendar: "Calendario mensual", previous: "Mes anterior", next: "Mes siguiente", clear: "Todas las fechas", selected: "Fecha seleccionada", load: "Consultar mes", partial: "Se muestran las citas de la página actual. Usa la paginación para consultar las demás." },
  "en-US": { calendar: "Monthly calendar", previous: "Previous month", next: "Next month", clear: "All dates", selected: "Selected date", load: "Load month", partial: "Events on the current page are shown. Use pagination to view the others." },
};

function civilDate(date) {
  return `${date.getUTCFullYear().toString().padStart(4, "0")}-${(date.getUTCMonth() + 1).toString().padStart(2, "0")}-${date.getUTCDate().toString().padStart(2, "0")}`;
}

function monthFromValue(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && civilDate(date) === value) return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  }
  const today = new Date();
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1));
}

export default function CalendarNavigator({ locale, value, onChange, onLoadMonth, onOpen, events, range, disabled }) {
  const t = labels[locale];
  const [month, setMonth] = useState(() => monthFromValue(value || range?.fromDate || ""));
  const [view, setView] = useState("month");
  const [anchor, setAnchor] = useState(() => value || range?.fromDate || civilDate(monthFromValue("")));
  useEffect(() => { if (value) { setMonth(monthFromValue(value)); setAnchor(value); } }, [value]);

  const firstDay = (month.getUTCDay() + 6) % 7;
  const firstCell = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1 - firstDay));
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(month);
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const shortWeekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const days = Array.from({ length: 42 }, (_, index) => new Date(firstCell.getTime() + index * 86400000));
  const bounds = (date) => ({ fromDate: civilDate(date), toDate: civilDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))) });
  const currentRange = bounds(month);
  const showingMonth = range?.fromDate === currentRange.fromDate && range?.toDate === currentRange.toDate;
  const moveMonth = (offset) => {
    const next = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + offset, 1));
    setMonth(next);
    setAnchor(civilDate(next));
    onLoadMonth(bounds(next));
  };

  const viewCopy = locale === "es-MX"
    ? { day: "Día", week: "Semana", month: "Mes", previous: "Período anterior", next: "Período siguiente", empty: "Sin citas en esta página.", select: "Seleccionar fecha" }
    : { day: "Day", week: "Week", month: "Month", previous: "Previous period", next: "Next period", empty: "No events on this page.", select: "Select date" };
  function rangeFor(date, mode) {
    const day = new Date(`${date}T00:00:00Z`);
    if (mode === "week") day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    const start = civilDate(day);
    if (mode === "month") return bounds(monthFromValue(date));
    if (mode === "week") day.setUTCDate(day.getUTCDate() + 6);
    return { fromDate: start, toDate: civilDate(day) };
  }
  function changeView(mode) {
    setView(mode);
    const reference = value || anchor;
    setAnchor(reference);
    setMonth(monthFromValue(reference));
    onLoadMonth(rangeFor(reference, mode));
  }
  function movePeriod(amount) {
    const day = new Date(`${anchor}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + amount * (view === "week" ? 7 : 1));
    const next = civilDate(day);
    setAnchor(next);
    setMonth(monthFromValue(next));
    onLoadMonth(rangeFor(next, view));
  }
  const viewPicker = <div className="auth-actions" role="group" aria-label={locale === "es-MX" ? "Vista del calendario" : "Calendar view"}>
    {["day", "week", "month"].map((mode) => <button key={mode} type="button" disabled={disabled} aria-pressed={view === mode} onClick={() => changeView(mode)}>{viewCopy[mode]}</button>)}
  </div>;
  if (view !== "month") {
    const period = rangeFor(anchor, view);
    const showingPeriod = (range?.fromDate === period.fromDate && range?.toDate === period.toDate) || (view === "day" && value === anchor && !range?.fromDate);
    const start = new Date(`${period.fromDate}T00:00:00Z`);
    const dates = Array.from({ length: view === "week" ? 7 : 1 }, (_, index) => new Date(start.getTime() + index * 86400000));
    return <section aria-label={viewCopy[view]}>
      {viewPicker}
      <div className="auth-actions">
        <button type="button" disabled={disabled} onClick={() => movePeriod(-1)}>{viewCopy.previous}</button>
        <strong aria-live="polite">{fullDate.format(dates[0])}{view === "week" ? ` – ${fullDate.format(dates[6])}` : ""}</strong>
        <button type="button" disabled={disabled} onClick={() => movePeriod(1)}>{viewCopy.next}</button>
      </div>
      {showingPeriod && events && <>
        <p>{t.partial}</p>
        {dates.map((day) => {
          const date = civilDate(day);
          const dayEvents = events.filter((event) => event.civilDate.slice(0, 10) === date);
          return <section key={date} aria-label={fullDate.format(day)}>
            <h4>{fullDate.format(day)}</h4>
            <button type="button" disabled={disabled} onClick={() => { setAnchor(date); setView("day"); onChange(date); }}>{viewCopy.select}</button>
            {dayEvents.length ? <ul>{dayEvents.map((event) => <li key={event.id}><button type="button" disabled={disabled} onClick={() => onOpen(event.id)}>{event.title}</button></li>)}</ul> : <p>{viewCopy.empty}</p>}
          </section>;
        })}
      </>}
    </section>;
  }
  return <section aria-label={t.calendar}>
    {viewPicker}
    <div className="auth-actions">
      <button type="button" disabled={disabled} onClick={() => moveMonth(-1)} aria-label={t.previous}>‹</button>
      <strong aria-live="polite">{monthName}</strong>
      <button type="button" disabled={disabled} onClick={() => moveMonth(1)} aria-label={t.next}>›</button>
      <button type="button" disabled={disabled} onClick={() => onLoadMonth(currentRange)}>{t.load}</button>
      <button type="button" disabled={disabled || !value} onClick={() => onChange("")}>{t.clear}</button>
    </div>
    {showingMonth && events && <p>{t.partial}</p>}
    <table>
      <thead><tr>{days.slice(0, 7).map((day) => <th key={civilDate(day)} scope="col">{shortWeekday.format(day)}</th>)}</tr></thead>
      <tbody>{Array.from({ length: 6 }, (_, week) => <tr key={week}>
        {days.slice(week * 7, week * 7 + 7).map((day) => {
          const date = civilDate(day);
          return <td key={date}><button type="button" disabled={disabled} aria-label={`${fullDate.format(day)}${value === date ? `, ${t.selected}` : ""}`} aria-pressed={value === date} onClick={() => onChange(date)}>{day.getUTCDate()}</button>
            {showingMonth && events?.filter((event) => event.civilDate.slice(0, 10) === date).map((event) => <div key={event.id}><button type="button" disabled={disabled} onClick={() => onOpen(event.id)}>{event.title}</button></div>)}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </section>;
}
