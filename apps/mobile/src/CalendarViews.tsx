import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import { useCivilCalendar } from "./useCivilCalendar";
import { useTimedCalendar } from "./useTimedCalendar";
import { CivilCalendarDetail } from "./CivilCalendarDetail";
import type { Locale } from "./strings";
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
export function CalendarViews({
  locale,
  session,
  appointments,
  onUnauthorized,
  onOpen,
  disabled,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointments: Appointment[];
  partial: boolean;
  onUnauthorized(): void;
  onOpen(id: string): void;
  disabled: boolean;
}) {
  const [civilId, setCivilId] = useState<string | null>(null);
  const [civilPending, setCivilPending] = useState(false);
  const es = locale === "es-MX";
  const [anchor, setAnchor] = useState(() => dayStart(new Date()));
  const [mode, setMode] = useState<ViewMode>("month");
  const start =
    mode === "month"
      ? new Date(anchor.getFullYear(), anchor.getMonth(), 1)
      : mode === "week"
        ? addDays(anchor, -((anchor.getDay() + 6) % 7))
        : dayStart(anchor);
  const end =
    mode === "month"
      ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
      : addDays(start, mode === "week" ? 7 : 1);
  const dates: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) dates.push(d);
  const civil = useCivilCalendar(
    dateKey(start),
    dateKey(end),
    session,
    true,
    onUnauthorized,
  );
  const timed = useTimedCalendar(
    start.toISOString(),
    end.toISOString(),
    session,
    appointments,
    onUnauthorized,
  );
  function move(n: number) {
    setAnchor(
      mode === "month"
        ? new Date(anchor.getFullYear(), anchor.getMonth() + n, 1)
        : addDays(anchor, n * (mode === "week" ? 7 : 1)),
    );
  }
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    selected = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={action}
      style={{ padding: 10, borderWidth: 1, opacity: disabled ? 0.6 : 1 }}
    >
      <Text>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 8 }}>
      <Text accessibilityRole="header">{es ? "Calendario" : "Calendar"}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {(
          [
            ["day", es ? "Día" : "Day"],
            ["week", es ? "Semana" : "Week"],
            ["month", es ? "Mes" : "Month"],
          ] as [ViewMode, string][]
        ).map(([value, label]) => (
          <View key={value}>
            {button(label, () => setMode(value), false, mode === value)}
          </View>
        ))}
        {button(es ? "Anterior" : "Previous", () => move(-1))}
        {button(es ? "Hoy" : "Today", () => setAnchor(dayStart(new Date())))}
        {button(es ? "Siguiente" : "Next", () => move(1))}
      </View>
      <Text>
        {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(start)}{" "}
        –{" "}
        {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
          addDays(end, -1),
        )}
      </Text>
      {(timed.state !== "ready" ||
        !!timed.cursor ||
        civil.state !== "ready" ||
        !!civil.cursor) && (
        <Text accessibilityLiveRegion="polite">
          {es
            ? "Vista parcial: hay páginas pendientes o datos que no se pudieron cargar."
            : "Partial view: pages remain or some data could not be loaded."}
        </Text>
      )}
      {dates.map((day) => {
        const key = dateKey(day);
        const next = addDays(day, 1);
        return (
          <View key={key}>
            <Text accessibilityRole="header">
              {new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(
                day,
              )}
            </Text>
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
                <Text key={item.id}>
                  <Text
                    accessibilityRole="button"
                    accessibilityState={{ disabled }}
                    onPress={disabled ? undefined : () => onOpen(item.id)}
                  >
                    {item.title}
                  </Text>
                  {item.priority === "URGENT"
                    ? es
                      ? " · Urgente"
                      : " · Urgent"
                    : ""}{" "}
                  ·{" "}
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                    hour12: true,
                  }).format(new Date(item.startsAt))}
                  {item.endsAt
                    ? " – " +
                      new Intl.DateTimeFormat(locale, {
                        dateStyle: "short",
                        timeStyle: "short",
                        hour12: true,
                      }).format(new Date(item.endsAt))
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
                </Text>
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
                <Text key={item.id}>
                  <Text
                    accessibilityRole="button"
                    accessibilityState={{ disabled: disabled || civilPending }}
                    onPress={
                      disabled || civilPending
                        ? undefined
                        : () => setCivilId(item.id)
                    }
                  >
                    {item.title}
                  </Text>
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
                </Text>
              ))}
          </View>
        );
      })}
      {civilId && (
        <CivilCalendarDetail
          key={civilId}
          locale={locale}
          appointmentId={civilId}
          session={session}
          onClose={() => {
            if (!civilPending) setCivilId(null);
          }}
          onUnauthorized={onUnauthorized}
          onPendingChange={setCivilPending}
          onChanged={civil.refresh}
        />
      )}
      {button(
        es ? "Actualizar citas con hora" : "Refresh timed appointments",
        timed.refresh,
        timed.state === "loading",
      )}
      {timed.state === "error" && (
        <>
          <Text accessibilityRole="alert">
            {es
              ? "No se pudieron cargar las citas con hora."
              : "Could not load timed appointments."}
          </Text>
          {button(es ? "Reintentar" : "Retry", timed.retry)}
        </>
      )}
      {timed.cursor &&
        timed.state === "ready" &&
        button(
          es ? "Más citas con hora" : "More timed appointments",
          timed.more,
        )}
      {button(
        es
          ? "Actualizar citas sin hora"
          : "Refresh appointments without a time",
        civil.refresh,
        civil.state === "loading",
      )}
      {civil.state === "error" && (
        <>
          <Text accessibilityRole="alert">
            {es
              ? "No se pudieron cargar las citas sin hora."
              : "Could not load appointments without a time."}
          </Text>
          {button(es ? "Reintentar" : "Retry", civil.retry)}
        </>
      )}
      {civil.cursor &&
        civil.state === "ready" &&
        button(
          es ? "Más citas sin hora" : "More appointments without a time",
          civil.more,
        )}
    </View>
  );
}
