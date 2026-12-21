import { useEffect, useRef, useState } from "react";

import { useCivilCalendar } from "./useCivilCalendar";
import { useTimedCalendar } from "./useTimedCalendar";
import { CivilCalendarDetail } from "./CivilCalendarDetail";
import type { Locale } from "./messages";
import type { EditableAppointment } from "./AppointmentEditor";

type ViewMode = "day" | "week" | "month";
type Appointment = EditableAppointment & {
  cancelledAt: string | null;
  completedAt: string | null;
};
const dayStart = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dateKey = (d: Date) =>
  `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mondayIndex = (d: Date) => (d.getDay() + 6) % 7;

export function CalendarViews({
  locale,
  appointments,
  onUnauthorized,
  onOpen,
  disabled,
  onCreate,
  onSearch,
  civilRevision,
}: {
  locale: Locale;
  appointments: Appointment[];
  partial: boolean;
  onUnauthorized(): void;
  onOpen(id: string): void;
  disabled: boolean;
  onCreate?: () => void;
  onSearch?: () => void;
  civilRevision?: number;
}) {
  const [civilId, setCivilId] = useState<string | null>(null);
  const [civilPending, setCivilPending] = useState(false);
  const es = locale === "es-MX";
  const [anchor, setAnchor] = useState(() => dayStart(new Date()));
  const [mode, setMode] = useState<ViewMode>("month");
  const dayControl = useRef<HTMLButtonElement>(null);
  const start =
    mode === "month"
      ? new Date(anchor.getFullYear(), anchor.getMonth(), 1)
      : mode === "week"
        ? addDays(anchor, -mondayIndex(anchor))
        : dayStart(anchor);
  const end =
    mode === "month"
      ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
      : addDays(start, mode === "week" ? 7 : 1);
  const dates: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) dates.push(d);
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const fullDateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  const firstMonday = addDays(start, -mondayIndex(start));
  const civil = useCivilCalendar(dateKey(start), dateKey(end), onUnauthorized);
  const previousRevision = useRef(civilRevision);
  useEffect(() => {
    if (previousRevision.current !== civilRevision) {
      previousRevision.current = civilRevision;
      civil.refresh();
    }
  }, [civilRevision, civil]);
  const timed = useTimedCalendar(
    start.toISOString(),
    end.toISOString(),
    appointments,
    onUnauthorized,
  );
  const loading = timed.state === "loading" || civil.state === "loading";
  const failed = timed.state === "error" || civil.state === "error";
  const hasMore = Boolean(timed.cursor || civil.cursor);
  const empty = !timed.items.length && !civil.items.length;
  const periodFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const timeFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
    hour12: true,
  });
  const today = dateKey(new Date());
  function move(n: number) {
    setAnchor((current) =>
      mode === "month"
        ? new Date(current.getFullYear(), current.getMonth() + n, 1)
        : addDays(current, n * (mode === "week" ? 7 : 1)),
    );
  }
  return (
    <section
      className="calendar calendar-views"
      aria-labelledby="calendar-title"
    >
      <div className="calendar-heading">
        <div className="calendar-heading-actions">
          {onSearch && (
            <button
              type="button"
              className="calendar-search"
              onClick={onSearch}
            >
              {es ? "Buscar" : "Search"}
            </button>
          )}
          {onCreate && (
            <button
              type="button"
              className="calendar-create"
              onClick={onCreate}
              disabled={disabled}
            >
              ＋ {es ? "Nueva cita" : "New appointment"}
            </button>
          )}
        </div>
        <div>
          <h2 id="calendar-title" tabIndex={-1}>
            {es ? "Tu agenda" : "Your agenda"}
          </h2>
          <p>
            {es
              ? "Organiza tus citas y mantén todo a la vista."
              : "Organize your appointments and keep everything in view."}
          </p>
        </div>
      </div>
      <div className="calendar-surface">
        <div
          className="calendar-toolbar"
          role="group"
          aria-label={es ? "Navegación del calendario" : "Calendar navigation"}
        >
          <div className="calendar-period">
            <button
              type="button"
              onClick={() => move(-1)}
              className="calendar-previous"
              aria-label={es ? "Período anterior" : "Previous period"}
            >
              {es ? "Período anterior" : "Previous period"}
            </button>
            <strong>
              {new Intl.DateTimeFormat(
                locale,
                mode === "month"
                  ? { month: "long", year: "numeric" }
                  : { dateStyle: "medium" },
              ).format(start)}
            </strong>
            <button
              type="button"
              onClick={() => move(1)}
              className="calendar-next"
              aria-label={es ? "Período siguiente" : "Next period"}
            >
              {es ? "Período siguiente" : "Next period"}
            </button>
            <button
              type="button"
              className="calendar-today"
              onClick={() => setAnchor(dayStart(new Date()))}
            >
              {es ? "Hoy" : "Today"}
            </button>
          </div>
          <div className="calendar-controls">
            {(
              [
                ["day", es ? "Día" : "Day"],
                ["week", es ? "Semana" : "Week"],
                ["month", es ? "Mes" : "Month"],
              ] as [ViewMode, string][]
            ).map(([value, label]) => (
              <button
                type="button"
                key={value}
                ref={value === "day" ? dayControl : undefined}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="calendar-range" aria-live="polite" aria-atomic="true">
          {periodFormat.format(start)}
          {mode !== "day" && ` – ${periodFormat.format(addDays(end, -1))}`}
          {" · "}
          {es ? "Zona horaria" : "Time zone"}:{" "}
          {timeFormat.resolvedOptions().timeZone}
        </p>
        <div role="status" aria-atomic="true">
          {loading ? (
            <p>{es ? "Cargando citas…" : "Loading appointments…"}</p>
          ) : failed ? (
            <p>
              {es
                ? "No se pudieron cargar todas las citas."
                : "Some appointments could not be loaded."}
            </p>
          ) : hasMore ? (
            <p>
              {es
                ? "Vista parcial. Carga más citas al final del calendario."
                : "Partial view. Load more appointments below the calendar."}
            </p>
          ) : empty ? (
            <p>
              {es
                ? "No hay citas en este período."
                : "No appointments in this period."}
            </p>
          ) : null}
        </div>
        {mode === "month" && (
          <div className="calendar-weekdays" aria-hidden="true">
            {Array.from({ length: 7 }, (_, index) => {
              const day = addDays(firstMonday, index);
              return (
                <span key={dateKey(day)}>{weekdayFormat.format(day)}</span>
              );
            })}
          </div>
        )}
        <ul
          className={
            mode === "month" ? "calendar-days calendar-month" : "calendar-days"
          }
          role="list"
          aria-busy={loading}
        >
          {dates.map((day, index) => {
            const key = dateKey(day);
            const next = addDays(day, 1);
            const dateLabel = (
              <time
                dateTime={key}
                aria-current={
                  mode === "day" && key === today ? "date" : undefined
                }
              >
                <strong className="calendar-date-full">
                  {fullDateFormat.format(day)}
                </strong>
                <strong className="calendar-date-number" aria-hidden="true">
                  {day.getDate()}
                </strong>
              </time>
            );
            return (
              <li
                key={key}
                className="calendar-event"
                style={
                  mode === "month" && index === 0
                    ? { gridColumnStart: mondayIndex(day) + 1 }
                    : undefined
                }
              >
                {mode === "day" ? (
                  dateLabel
                ) : (
                  <button
                    type="button"
                    className="calendar-open-day"
                    aria-current={key === today ? "date" : undefined}
                    aria-label={
                      (es ? "Ver día, " : "View day, ") +
                      fullDateFormat.format(day)
                    }
                    onClick={() => {
                      setAnchor(day);
                      setMode("day");
                      dayControl.current?.focus();
                    }}
                  >
                    {dateLabel}
                  </button>
                )}
                {timed.items
                  .filter((item) => {
                    const startAt = new Date(item.startsAt);
                    if (!Number.isFinite(startAt.getTime())) return false;
                    if (!item.endsAt) return startAt >= day && startAt < next;
                    const endAt = new Date(item.endsAt);
                    return (
                      Number.isFinite(endAt.getTime()) &&
                      startAt < next &&
                      endAt > day
                    );
                  })
                  .map((item) => (
                    <div key={item.id}>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onOpen(item.id)}
                      >
                        {item.title}
                      </button>
                      {item.priority === "URGENT"
                        ? es
                          ? " · Urgente"
                          : " · Urgent"
                        : ""}{" "}
                      · {timeFormat.format(new Date(item.startsAt))}
                      {item.endsAt
                        ? ` – ${timeFormat.format(new Date(item.endsAt))}`
                        : ""}
                      {item.cancelledAt
                        ? es
                          ? " · Cancelada"
                          : " · Cancelled"
                        : ""}
                      {item.completedAt
                        ? es
                          ? " · Realizada"
                          : " · Completed"
                        : ""}
                    </div>
                  ))}
                {civil.items
                  .filter((item) =>
                    item.type === "DATE_ONLY"
                      ? item.startDate === key
                      : item.startDate <= key &&
                        !!item.endDate &&
                        key < item.endDate,
                  )
                  .map((item) => (
                    <div key={item.id}>
                      <button
                        type="button"
                        disabled={disabled || civilPending}
                        onClick={() => setCivilId(item.id)}
                      >
                        {item.title}
                      </button>
                      {item.priority === "URGENT"
                        ? es
                          ? " · Urgente"
                          : " · Urgent"
                        : ""}{" "}
                      ·{" "}
                      {item.type === "DATE_ONLY"
                        ? es
                          ? "Solo fecha"
                          : "Date only"
                        : es
                          ? "Todo el día"
                          : "All day"}
                      {item.cancelledAt
                        ? es
                          ? " · Cancelada"
                          : " · Cancelled"
                        : ""}
                      {item.completedAt
                        ? es
                          ? " · Realizada"
                          : " · Completed"
                        : ""}
                    </div>
                  ))}
              </li>
            );
          })}
        </ul>
      </div>
      {civilId && (
        <CivilCalendarDetail
          key={civilId}
          locale={locale}
          appointmentId={civilId}
          onClose={() => {
            if (!civilPending) setCivilId(null);
          }}
          onUnauthorized={onUnauthorized}
          onPendingChange={setCivilPending}
          onChanged={civil.refresh}
        />
      )}
      <div className="calendar-data-controls">
        <button
          type="button"
          disabled={timed.state === "loading"}
          onClick={timed.refresh}
        >
          {es ? "Actualizar citas con hora" : "Refresh timed appointments"}
        </button>
        {timed.state === "error" && (
          <p role="alert">
            {es
              ? "No se pudieron cargar las citas con hora."
              : "Could not load timed appointments."}{" "}
            <button type="button" onClick={timed.retry}>
              {es ? "Reintentar" : "Retry"}
            </button>
          </p>
        )}
        {timed.cursor && timed.state === "ready" && (
          <button type="button" onClick={timed.more}>
            {es ? "Más citas con hora" : "More timed appointments"}
          </button>
        )}
        <button
          type="button"
          disabled={civil.state === "loading"}
          onClick={civil.refresh}
        >
          {es
            ? "Actualizar citas sin hora"
            : "Refresh appointments without a time"}
        </button>
        {civil.state === "error" && (
          <p role="alert">
            {es
              ? "No se pudieron cargar las citas sin hora."
              : "Could not load appointments without a time."}{" "}
            <button type="button" onClick={civil.retry}>
              {es ? "Reintentar" : "Retry"}
            </button>
          </p>
        )}
        {civil.cursor && civil.state === "ready" && (
          <button type="button" onClick={civil.more}>
            {es ? "Más citas sin hora" : "More appointments without a time"}
          </button>
        )}
      </div>
    </section>
  );
}
