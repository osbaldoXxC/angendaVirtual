import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Content = { title: string; reason: string; place: string };
type Item = {
  revision: number;
  actorId: string;
  occurredAt: string;
  previousContent: Content;
  correctedContent: Content;
  justification: string;
};
const validContent = (value: Content) =>
  value &&
  typeof value === "object" &&
  typeof value.title === "string" &&
  typeof value.reason === "string" &&
  typeof value.place === "string";
export function HistoricalCorrectionHistory({
  locale,
  session,
  appointmentId,
  civil = false,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  civil?: boolean;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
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
  async function load(next?: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointmentId)}/historical-corrections/history`;
      const response = await session.read(next ? `${base}/page/${next}` : base);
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
        !(data.nextCursor === null || Number.isInteger(data.nextCursor)) ||
        !data.items.every(
          (item: Item) =>
            Number.isInteger(item.revision) &&
            typeof item.actorId === "string" &&
            typeof item.occurredAt === "string" &&
            Number.isFinite(Date.parse(item.occurredAt)) &&
            typeof item.justification === "string" &&
            validContent(item.previousContent) &&
            validContent(item.correctedContent),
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
  const content = (value: Content) => (
    <View>
      <Text style={themed.text}>
        {es ? "Título" : "Title"}: {value.title}
      </Text>
      <Text style={themed.text}>
        {es ? "Motivo" : "Reason"}: {value.reason}
      </Text>
      <Text style={themed.text}>
        {es ? "Lugar" : "Place"}: {value.place}
      </Text>
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Historial de correcciones" : "Correction history"}
      </Text>
      {button(
        es ? "Consultar correcciones" : "Load corrections",
        () => void load(),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es ? "No se pudo cargar el historial." : "Could not load history."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "Sin correcciones." : "No corrections."}
        </Text>
      )}
      {items.map((item) => (
        <View key={item.revision}>
          <Text style={themed.text}>
            {es ? "Corrección" : "Correction"} {item.revision} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.occurredAt))}{" "}
            · {es ? "Autor" : "Actor"}: {item.actorId}
          </Text>
          <Text style={themed.text}>
            {es ? "Justificación" : "Justification"}: {item.justification}
          </Text>
          <Text style={themed.text}>{es ? "Antes" : "Before"}</Text>
          {content(item.previousContent)}
          <Text style={themed.text}>{es ? "Después" : "After"}</Text>
          {content(item.correctedContent)}
        </View>
      ))}
      {cursor !== null &&
        button(es ? "Cargar más" : "Load more", () => void load(cursor))}
    </View>
  );
}
