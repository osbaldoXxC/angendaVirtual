import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = {
  id: string;
  appointmentId: string;
  dueAt: string;
  revision: number;
};
export function ReceivedReminders({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [owner, setOwner] = useState("");
  const [active, setActive] = useState("");
  const [items, setItems] = useState<Item[]>([]);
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
  async function load(selected: string, next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const base = `/api/v1/reminders/received/owner/${encodeURIComponent(selected)}`;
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
          (item: Item) =>
            typeof item.id === "string" &&
            typeof item.appointmentId === "string" &&
            typeof item.dueAt === "string" &&
            Number.isFinite(Date.parse(item.dueAt)) &&
            Number.isInteger(item.revision),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setActive(selected);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Recordatorios asignados" : "Assigned reminders"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Consulta por propietario; el envío todavía no está habilitado."
          : "Look up by owner; delivery is not enabled yet."}
      </Text>
      <Text style={themed.text}>
        {es ? "Identificador del propietario" : "Owner identifier"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={
          es ? "Identificador del propietario" : "Owner identifier"
        }
        editable={!busy}
        value={owner}
        onChangeText={(value) => {
          setOwner(value);
          setItems([]);
          setCursor(null);
          setActive("");
          setLoaded(false);
          setError(false);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(
        es ? "Consultar" : "Load",
        () => void load(owner.trim()),
        !owner.trim(),
      )}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar los recordatorios; revisa el vínculo y el identificador."
            : "Could not load reminders; check the link and identifier."}
        </Text>
      )}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {es ? "No hay recordatorios pendientes." : "No pending reminders."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.id}>
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(item.dueAt))}{" "}
          · {es ? "Cita" : "Appointment"}: {item.appointmentId}
        </Text>
      ))}
      {cursor &&
        active &&
        button(
          es ? "Cargar más" : "Load more",
          () => void load(active, cursor),
        )}
    </View>
  );
}
