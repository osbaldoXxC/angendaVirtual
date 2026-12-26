import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = {
  id: string;
  recipientId: string;
  dueAt: string;
  revision: number;
  cancelledAt: string;
  processedAt: string | null;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function ReminderHistory({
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
  const es = locale === "es-MX",
    flight = useRef(false),
    generation = useRef(0);
  const [items, setItems] = useState<Item[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(false);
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
      const base = `/api/v1/reminders/appointment/${encodeURIComponent(appointmentId)}/history`,
        response = await session.read(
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
      const date = (v: unknown) =>
        typeof v === "string" && Number.isFinite(Date.parse(v));
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(
          (x: Item) =>
            uuid.test(x.id) &&
            uuid.test(x.recipientId) &&
            date(x.dueAt) &&
            date(x.cancelledAt) &&
            (x.processedAt === null || date(x.processedAt)) &&
            Number.isInteger(x.revision) &&
            x.revision > 0,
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
  const format = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: true,
    }).format(new Date(value));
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
        {es
          ? "Historial de recordatorios cancelados"
          : "Cancelled reminder history"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Muestra registros cancelados; no indica por qué se cancelaron ni los reactiva."
          : "Shows cancelled records; it does not state why they were cancelled or reactivate them."}
      </Text>
      {button(es ? "Consultar historial" : "Load history", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es ? "No se pudo cargar el historial." : "Could not load history."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "No hay registros cancelados." : "No cancelled records."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.id}>
          {es ? "Destinatario" : "Recipient"}: {item.recipientId} ·{" "}
          {es ? "Previsto" : "Due"}: {format(item.dueAt)} ·{" "}
          {es ? "Cancelado" : "Cancelled"}: {format(item.cancelledAt)} ·{" "}
          {es ? "Versión" : "Version"}: {item.revision}
          {item.processedAt
            ? ` · ${es ? "Procesado" : "Processed"}: ${format(item.processedAt)}`
            : ""}
        </Text>
      ))}
      {cursor &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
