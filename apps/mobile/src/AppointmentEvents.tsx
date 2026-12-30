import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Event = {
  id: string;
  actorId: string;
  operation: string;
  occurredAt: string;
};
export function AppointmentEvents({
  locale,
  session,
  appointmentId,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Event[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/appointments/${encodeURIComponent(appointmentId)}/events`;
      const response = await session.read(
        next ? `${base}/page/${encodeURIComponent(next)}` : base,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (item: Event) =>
            typeof item.id === "string" &&
            typeof item.actorId === "string" &&
            typeof item.operation === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Eventos registrados" : "Recorded events"}
      </Text>
      {button(es ? "Consultar eventos" : "Load events", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es ? "No se pudieron cargar los eventos." : "Could not load events."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "Sin eventos registrados." : "No recorded events."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.id}>
          {item.operation} ·{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(item.occurredAt))}{" "}
          · {es ? "Autor" : "Actor"}: {item.actorId}
        </Text>
      ))}
      {cursor &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
