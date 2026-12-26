import { useNativeTheme } from "./native-theme";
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
  civilRevision,
  session,
  appointments,
  onUnauthorized,
  onOpen,
  disabled,
}: {
  locale: Locale;
  civilRevision?: number;
  session: ReturnType<typeof createMobileSession>;
  appointments: Appointment[];
  partial: boolean;
  onUnauthorized(): void;
  onOpen(id: string): void;
  disabled: boolean;
}) {
  const { themed, palette } = useNativeTheme();
  const [civilId, setCivilId] = useState<string | null>(null);
  const [civilPending, setCivilPending] = useState(false);
  const es = locale === "es-MX";
  const [anchor, setAnchor] = useState(() => dayStart(new Date()));
  const [mode, setMode] = useState<ViewMode>("month");
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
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
    civilRevision,
  );
  const timed = useTimedCalendar(
    start.toISOString(),
    end.toISOString(),
    session,
    appointments,
    onUnauthorized,
  );
  function move(n: number) {
    if (mode === "month") setSelectedDay(null);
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
      style={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 12,
        borderRadius: 10,
        backgroundColor: selected ? palette.secondary : palette.surface,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Text style={[themed.text, { color: palette.info, fontWeight: "600" }]}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 12 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Calendario" : "Calendar"}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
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
        {button(es ? "Hoy" : "Today", () => {
          setAnchor(dayStart(new Date()));
          setSelectedDay(null);
        })}
        {button(es ? "Siguiente" : "Next", () => move(1))}
      </View>
      <Text style={themed.text}>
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
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {es
            ? "Vista parcial: hay páginas pendientes o datos que no se pudieron cargar."
            : "Partial view: pages remain or some data could not be loaded."}
        </Text>
      )}
      {mode === "month" && (
        <>
          <View style={{ flexDirection: "row" }}>
            {Array.from({ length: 7 }, (_, index) => {
              const date = new Date(2024, 0, 1 + index);
              return (
                <Text
                  key={index}
                  style={[
                    themed.text,
                    {
                      width: "14.2857%",
                      textAlign: "center",
                      color: palette.muted,
                    },
                  ]}
                >
                  {new Intl.DateTimeFormat(locale, {
                    weekday: "narrow",
                  }).format(date)}
                </Text>
              );
            })}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {Array.from({ length: (start.getDay() + 6) % 7 }, (_, index) => (
              <View
                key={`blank-${index}`}
                style={{ width: "14.2857%", height: 44 }}
              />
            ))}
            {dates.map((day) => (
              <Pressable
                key={dateKey(day)}
                accessibilityRole="button"
                accessibilityLabel={new Intl.DateTimeFormat(locale, {
                  dateStyle: "full",
                }).format(day)}
                accessibilityState={{
                  selected:
                    selectedDay !== null &&
                    dateKey(day) === dateKey(selectedDay),
                }}
                onPress={() => setSelectedDay(day)}
                style={{
                  width: "14.2857%",
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={[
                    themed.text,
                    {
                      overflow: "hidden",
                      textAlign: "center",
                      textAlignVertical: "center",
                      width: 36,
                      height: 36,
                      lineHeight: 36,
                      borderRadius: 18,
                      backgroundColor:
                        selectedDay !== null &&
                        dateKey(day) === dateKey(selectedDay)
                          ? palette.selection
                          : "transparent",
                      color:
                        selectedDay !== null &&
                        dateKey(day) === dateKey(selectedDay)
                          ? palette.onSelection
                          : palette.text,
                    },
                  ]}
                >
                  {day.getDate()}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {(mode === "month" && selectedDay
        ? dates.filter((day) => dateKey(day) === dateKey(selectedDay))
        : dates
      ).map((day) => {
        const key = dateKey(day);
        const next = addDays(day, 1);
        return (
          <View key={key}>
            <Text style={themed.text} accessibilityRole="header">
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
                <Text style={themed.text} key={item.id}>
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
                <Text style={themed.text} key={item.id}>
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
          <Text style={themed.text} accessibilityRole="alert">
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
          <Text style={themed.text} accessibilityRole="alert">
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
