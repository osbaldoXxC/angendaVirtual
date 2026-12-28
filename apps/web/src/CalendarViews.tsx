import { ViewPositionContext } from "./view-position";
import { useContext } from "react";
import { LoadingSkeleton } from "./LoadingSkeleton";
import { images } from "./brand-assets";
import { agendaAmbience } from "../../../config/agenda-ambience";
import { useEventStyle } from "./Appearance";
import { DayPicker, NightLake, EmptySchedule } from "./AgendaOverview";
import { Glyph } from "./WorkspaceNavigation";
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
  onAri,
  onShared,
  onSearch,
  rangeRevision,
  civilRevision,
  creation,
}: {
  locale: Locale;
  appointments: Appointment[];
  partial: boolean;
  onUnauthorized(): void;
  onOpen(id: string): void;
  disabled: boolean;
  onCreate?: (date: string) => void;
  onAri?: () => void;
  onShared?: () => void;
  onSearch?: () => void;
  rangeRevision?: number;
  civilRevision?: number;
  creation?: "timed" | "civil" | null;
}) {
  const eventStyle = useEventStyle();
  const [civilId, setCivilId] = useState<string | null>(null);
  const [civilPending, setCivilPending] = useState(false);
  const es = locale === "es-MX";
  const position = useContext(ViewPositionContext);
  const [anchor, setAnchor] = useState(
    () => position?.calendar?.anchor ?? dayStart(new Date()),
  );
  const [mode, setMode] = useState<ViewMode>(position?.calendar?.mode ?? "day");
  useEffect(() => {
    if (position) position.calendar = { mode, anchor };
  }, [position, mode, anchor]);
  const [ambience, setAmbience] = useState(() => agendaAmbience(new Date()));
  useEffect(() => {
    const timer = setInterval(
      () => setAmbience(agendaAmbience(new Date())),
      60_000,
    );
    return () => clearInterval(timer);
  }, []);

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
    rangeRevision ?? appointments,
    onUnauthorized,
  );
  const loading = timed.state === "loading" || civil.state === "loading";
  const failed = timed.state === "error" || civil.state === "error";
  const hasMore = Boolean(timed.cursor || civil.cursor);
  const timedRows = timed.snapshot ?? timed.items;
  const civilRows = civil.snapshot ?? civil.items;
  const empty = !timedRows.length && !civilRows.length;
  const [adding, setAdding] = useState<typeof creation>(null);
  useEffect(() => {
    setAdding(creation);
  }, [rangeRevision, creation]);
  useEffect(() => {
    if (!loading) setAdding(null);
  }, [loading]);
  const pendingRow =
    (timed.state === "loading" &&
      (timed.snapshot === undefined || !!timed.cursor || adding === "timed")) ||
    (civil.state === "loading" &&
      (civil.snapshot === undefined || !!civil.cursor || adding === "civil"));
  const periodFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const timeFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
    hour12: true,
  });
  const today = dateKey(new Date());
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const weeklyClock = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const matches = (day: Date) => {
    const next = addDays(day, 1),
      key = dateKey(day);
    const scheduled = timedRows
      .filter((item) => {
        const at = new Date(item.startsAt);
        return item.endsAt
          ? at < next && new Date(item.endsAt) > day
          : at >= day && at < next;
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const allDay = civilRows.filter((item) =>
      item.type === "DATE_ONLY"
        ? item.startDate === key
        : item.startDate <= key && !!item.endDate && key < item.endDate,
    );
    return { scheduled, allDay, count: scheduled.length + allDay.length };
  };
  const byId = new Map(appointments.map((item) => [item.id, item]));
  const weekDays = mode === "week" ? dates.map(matches) : [];
  const scheduledHours = weekDays.flatMap(({ scheduled }, index) =>
    scheduled.flatMap((item) => {
      const day = dates[index];
      const starts = new Date(Math.max(Date.parse(item.startsAt), +day));
      const end = item.endsAt ? Date.parse(item.endsAt) - 1 : +starts;
      const finishes = new Date(Math.min(end, +addDays(day, 1) - 1));
      return [starts.getHours(), finishes.getHours()];
    }),
  );
  const firstHour = Math.min(8, ...scheduledHours);
  const lastHour = Math.max(18, ...scheduledHours);
  const hours = Array.from(
    { length: lastHour - firstHour + 1 },
    (_, index) => firstHour + index,
  );
  const showAllDay = weekDays.some(({ allDay }) => allDay.length > 0);
  const selected = matches(anchor);
  const upcoming = selected.scheduled.find(
    (item) =>
      !item.cancelledAt &&
      !item.completedAt &&
      new Date(item.startsAt) >= anchor &&
      Date.parse(item.startsAt) >= Date.now(),
  );
  const amount = [...selected.scheduled, ...selected.allDay].filter(
    (item) => !item.cancelledAt,
  ).length;
  const readableDate = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const title = readableDate.format(anchor);
  const zone = timeFormat.resolvedOptions().timeZone;
  function choose(date: Date) {
    setAnchor(date);
    setMode("day");
    dayControl.current?.focus();
  }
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
        <div className="calendar-name">
          <h2 id="calendar-title" tabIndex={-1}>
            {es ? "Mi agenda" : "My agenda"}
          </h2>
          {onShared && (
            <button
              type="button"
              className="av-switch-agenda"
              disabled={disabled}
              onClick={onShared}
              aria-label={es ? "Agenda compartida" : "Shared agenda"}
              title={es ? "Agenda compartida" : "Shared agenda"}
            >
              <Glyph name="requests" />
              <span>{es ? "Agendas compartidas" : "Shared agendas"}</span>
            </button>
          )}
        </div>
        <div className="calendar-heading-actions">
          {onSearch && (
            <button
              type="button"
              className="calendar-search"
              aria-label={es ? "Buscar" : "Search"}
              onClick={onSearch}
            >
              <Glyph name="search" />
              <span>{es ? "Buscar" : "Search"}</span>
            </button>
          )}
          {onCreate && (
            <button
              type="button"
              className="calendar-create primary"
              onClick={() => onCreate(dateKey(anchor))}
              disabled={disabled}
            >
              <Glyph name="plus" />
              {es ? "Nueva cita" : "New appointment"}
            </button>
          )}
          <details
            className="calendar-more"
            onKeyDown={(event) => {
              if (event.key === "Escape" && event.currentTarget.open) {
                event.preventDefault();
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary>{es ? "Más acciones" : "More actions"}</summary>
            <div className="calendar-more-panel">
              {onAri && (
                <button type="button" onClick={onAri}>
                  <Glyph name="assistant" />
                  {es ? "Pregúntale a Ari" : "Ask Ari"}
                </button>
              )}
              <button
                type="button"
                disabled={timed.state === "loading"}
                onClick={timed.refresh}
              >
                {es
                  ? "Actualizar citas con hora"
                  : "Refresh timed appointments"}
              </button>
              <button
                type="button"
                disabled={civil.state === "loading"}
                onClick={civil.refresh}
              >
                {es
                  ? "Actualizar citas sin hora"
                  : "Refresh appointments without a time"}
              </button>
            </div>
          </details>
        </div>
      </div>
      {mode === "day" && (
        <div className="av-welcome" data-ambience={ambience}>
          {ambience === "night" ? (
            <NightLake />
          ) : (
            <img
              className="av-landscape"
              src={images[ambience]}
              alt=""
              aria-hidden="true"
            />
          )}
          <div>
            <h3>
              {title.charAt(0).toLocaleUpperCase(locale) + title.slice(1)}
            </h3>
            {!loading && !failed && !hasMore && (
              <p>
                {amount === 0
                  ? es
                    ? "Tienes el día libre."
                    : "Your day is free."
                  : es
                    ? amount === 1
                      ? "Tienes una cita."
                      : "Tienes " + amount + " citas."
                    : amount === 1
                      ? "You have one appointment."
                      : "You have " + amount + " appointments."}{" "}
                {upcoming && (es ? "La próxima es a las " : "Next at ")}
                {upcoming && clock.format(new Date(upcoming.startsAt))}
              </p>
            )}
          </div>
          <img
            className="av-mascot"
            src={images.ari}
            alt=""
            width="146"
            height="146"
          />
        </div>
      )}
      <div className="av-calendar-layout" data-view={mode}>
        <img
          className="av-calendar-atmosphere"
          src={images[ambience]}
          alt=""
          aria-hidden="true"
        />
        {mode !== "month" && (
          <DayPicker
            key={dateKey(anchor)}
            anchor={anchor}
            select={mode === "week" ? setAnchor : choose}
            locale={locale}
          />
        )}
        <div className="calendar-surface">
          <div
            className="calendar-toolbar"
            tabIndex={-1}
            role="group"
            aria-label={
              es ? "Navegación del calendario" : "Calendar navigation"
            }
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
                {mode === "day" && dateKey(anchor) === today
                  ? es
                    ? "Mis citas"
                    : "Schedule"
                  : new Intl.DateTimeFormat(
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
            {mode !== "week" && (
              <>
                {" · "}
                {es ? "Zona horaria" : "Time zone"}: {zone}
              </>
            )}
          </p>
          <div role="status" aria-atomic="true">
            {loading ? (
              pendingRow ? (
                <p>{es ? "Cargando citas…" : "Loading appointments…"}</p>
              ) : (
                <span className="av-skeleton-label">
                  {es ? "Actualizando citas…" : "Refreshing appointments…"}
                </span>
              )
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
            ) : empty && mode === "day" ? (
              <div className="calendar-empty-day">
                <EmptySchedule />
                <strong>
                  {dateKey(anchor) === today
                    ? es
                      ? "No tienes citas para hoy"
                      : "No appointments today"
                    : es
                      ? "No tienes citas para este día"
                      : "No appointments on this day"}
                </strong>
                {onCreate && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onCreate(dateKey(anchor))}
                  >
                    <Glyph name="plus" />
                    {es ? "Agendar una cita" : "Schedule an appointment"}
                  </button>
                )}
              </div>
            ) : empty ? (
              <p className="calendar-empty">
                <Glyph name="agenda" />
                <span>
                  {es
                    ? "No hay citas en este período."
                    : "No appointments in this period."}
                </span>
              </p>
            ) : null}
          </div>
          {mode !== "day" && pendingRow && <LoadingSkeleton shape="event" />}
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
          <div
            className={mode === "week" ? "calendar-week-scroll" : undefined}
            role={mode === "week" ? "region" : undefined}
            aria-label={
              mode === "week"
                ? es
                  ? "Horarios de la semana"
                  : "Weekly schedule"
                : undefined
            }
            tabIndex={mode === "week" ? 0 : undefined}
          >
            {mode === "week" && (
              <div className="calendar-week-hours" aria-hidden="true">
                <span />
                {showAllDay && <span>{es ? "Sin hora" : "Untimed"}</span>}
                {hours.map((hour) => (
                  <span className="calendar-week-hour" key={hour}>
                    {clock.format(new Date(2000, 0, 1, hour))}
                  </span>
                ))}
              </div>
            )}
            <ul
              className={
                mode === "month"
                  ? "calendar-days calendar-month"
                  : "calendar-days"
              }
              role="list"
              aria-busy={loading}
            >
              {dates.map((day, index) => {
                const key = dateKey(day);
                const { scheduled, allDay, count } = matches(day);
                const civilEvents = allDay.map((item) => (
                  <div
                    key={item.id}
                    className="av-event"
                    style={eventStyle(
                      item.id,
                      item.priority === "URGENT" ? "urgent" : "civil",
                    )}
                  >
                    <b>
                      <Glyph name="agenda" />
                    </b>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      disabled={
                        disabled ||
                        civilPending ||
                        (civil.state === "loading" && !civil.cursor)
                      }
                      onClick={() => setCivilId(item.id)}
                    >
                      {item.title}
                    </button>
                    <small>
                      {item.priority === "URGENT"
                        ? es
                          ? " · Urgente"
                          : " · Urgent"
                        : ""}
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
                    </small>
                  </div>
                ));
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
                    {mode === "week" && (
                      <span className="calendar-week-date" aria-hidden="true">
                        {weekdayFormat.format(day)}{" "}
                        <strong>{day.getDate()}</strong>
                      </span>
                    )}
                  </time>
                );
                function timedEvent(item: (typeof scheduled)[number]) {
                  const loaded = byId.get(item.id);
                  const info =
                    loaded &&
                    Date.parse(loaded.startsAt) === Date.parse(item.startsAt)
                      ? loaded
                      : undefined;
                  const time = (value: string) =>
                    dateKey(new Date(value)) === key
                      ? clock.format(new Date(value))
                      : timeFormat.format(new Date(value));
                  const weekly = mode === "week";
                  const urgent = item.priority === "URGENT";
                  const rangeEnd = item.endsAt;
                  return (
                    <div
                      key={item.id}
                      className="av-event"
                      style={eventStyle(
                        item.id,
                        urgent
                          ? "urgent"
                          : info?.visibility === "SHARED"
                            ? "shared"
                            : "timed",
                      )}
                    >
                      {weekly ? (
                        <span className="calendar-week-event-time">
                          <time dateTime={item.startsAt}>
                            {weeklyClock.format(new Date(item.startsAt))}
                          </time>
                          {rangeEnd && (
                            <>
                              {"–"}
                              <time dateTime={rangeEnd}>
                                {weeklyClock.format(new Date(rangeEnd))}
                              </time>
                            </>
                          )}
                        </span>
                      ) : (
                        <time dateTime={item.startsAt}>
                          {time(item.startsAt)}
                        </time>
                      )}
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        data-calendar-appointment={item.id}
                        disabled={
                          disabled ||
                          (timed.state === "loading" && !timed.cursor)
                        }
                        onClick={() => onOpen(item.id)}
                      >
                        {item.title}
                      </button>
                      <small
                        hidden={
                          weekly &&
                          !urgent &&
                          !item.cancelledAt &&
                          !item.completedAt
                        }
                      >
                        {!weekly && (
                          <>
                            {info?.place &&
                              info.place + (item.endsAt ? " · " : "")}
                            {item.endsAt && (es ? "Hasta " : "Until ")}
                            {item.endsAt && time(item.endsAt)}
                            {info?.visibility && (
                              <em>
                                <Glyph
                                  name={
                                    info.visibility === "SHARED"
                                      ? "requests"
                                      : "lock"
                                  }
                                />
                                {info.visibility === "SHARED"
                                  ? es
                                    ? "Compartida"
                                    : "Shared"
                                  : es
                                    ? "Privada"
                                    : "Private"}
                              </em>
                            )}
                          </>
                        )}
                        {urgent ? (es ? " · Urgente" : " · Urgent") : ""}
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
                      </small>
                    </div>
                  );
                }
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
                          fullDateFormat.format(day) +
                          (count
                            ? " · " + count + (es ? " citas" : " appointments")
                            : "")
                        }
                        data-selected={key === dateKey(anchor)}
                        onClick={() => choose(day)}
                      >
                        {dateLabel}
                        {mode === "month" && count > 0 && (
                          <small className="av-density" aria-hidden="true">
                            {count}
                          </small>
                        )}
                      </button>
                    )}
                    {mode === "week" ? (
                      <>
                        {showAllDay && (
                          <div className="calendar-week-slot">
                            {civilEvents}
                          </div>
                        )}
                        {hours.map((hour) => (
                          <div className="calendar-week-slot" key={hour}>
                            {scheduled
                              .filter((item) => {
                                const instant = new Date(item.startsAt);
                                return (
                                  (instant < day ? 0 : instant.getHours()) ===
                                  hour
                                );
                              })
                              .map(timedEvent)}
                          </div>
                        ))}
                      </>
                    ) : (
                      <>
                        {scheduled.map(timedEvent)}
                        {civilEvents}
                        {mode === "day" && pendingRow && (
                          <LoadingSkeleton shape="event" />
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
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
